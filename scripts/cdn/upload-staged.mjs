#!/usr/bin/env node
// Uploads the staged CDN folder (cdn-out/models) to the R2 bucket with rclone (ADR 0030).
// The Cloudflare dashboard only takes files up to 300 MB; the weights are several GB.
//
//   npm run cdn:upload            (or: node scripts/cdn/upload-staged.mjs [--staged cdn-out])
//   npm run cdn:upload:prune      (then deletes the local copy of what is now on the CDN)
//
// Needs rclone installed (winget install Rclone.Rclone) and the R2 keys in the file .env.cdn at
// the root of the repository (never committed: .gitignore covers .env*). The first run creates
// that file as a template to fill in.
//
// Order matters: the model files go first and models/manifest.json last, so the app is never
// pointed at a file that is not there yet. It can be interrupted and run again: files already on
// the CDN with the same content (MD5) are skipped; a file whose upload was cut or that differs
// from the local copy is uploaded again. Dates are ignored: copying the weights changes them.
// Published versions are protected elsewhere: each version has its own folder and
// build-manifest.mjs refuses to change the hash of a file of a published version.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const staged = argv.includes('--staged') ? argv[argv.indexOf('--staged') + 1] : 'cdn-out';
const envFile = '.env.cdn';
const TEMPLATE = `# Claves de R2 para subir al CDN (npm run cdn:upload). Este archivo no se sube a git.
# Token: Cloudflare > R2 > Tokens de API > "Lectura y escritura de objetos" sobre el bucket.
R2_BUCKET=formax3d-cdn
R2_ENDPOINT=https://8c9e19e5610f1b4b158ca4bfa554c803.r2.cloudflarestorage.com
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
`;

const fail = (message) => {
  console.error(`\n${message}`);
  process.exit(1);
};

if (!existsSync(envFile)) {
  writeFileSync(envFile, TEMPLATE);
  fail(`He creado ${envFile}. Abre ese archivo, pega el Access Key ID y el Secret Access Key de tu token de R2 y vuelve a lanzar este comando.`);
}
const env = Object.fromEntries(
  readFileSync(envFile, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.trim().startsWith('#') && l.includes('='))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]),
);
for (const key of ['R2_BUCKET', 'R2_ENDPOINT', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']) {
  if (!env[key]) fail(`Falta ${key} en ${envFile}.`);
}

const models = path.join(staged, 'models');
const manifestFile = path.join(models, 'manifest.json');
if (!existsSync(manifestFile)) fail(`No existe ${manifestFile}. Genera antes el manifiesto:\n  node scripts/cdn/build-manifest.mjs --staged ${staged}`);
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
if (!manifest.models?.length) fail(`${manifestFile} no tiene modelos: no se sube un manifiesto vacío.`);

// rclone reads a remote called "r2" from these variables: nothing is written to its config file.
const rcloneEnv = {
  ...process.env,
  RCLONE_CONFIG_R2_TYPE: 's3',
  RCLONE_CONFIG_R2_PROVIDER: 'Cloudflare',
  RCLONE_CONFIG_R2_ACCESS_KEY_ID: env.R2_ACCESS_KEY_ID,
  RCLONE_CONFIG_R2_SECRET_ACCESS_KEY: env.R2_SECRET_ACCESS_KEY,
  RCLONE_CONFIG_R2_ENDPOINT: env.R2_ENDPOINT,
  RCLONE_CONFIG_R2_REGION: 'auto',
  // A token limited to objects of one bucket cannot list or create buckets.
  RCLONE_CONFIG_R2_NO_CHECK_BUCKET: 'true',
};
const rclone = (...args) => spawnSync('rclone', args, { stdio: 'inherit', env: rcloneEnv });

if (rclone('version', '--check=false').error) fail('No encuentro rclone. Instálalo (winget install Rclone.Rclone), abre una terminal nueva y vuelve a lanzar este comando.');

// Only the files build-manifest.mjs listed (new files of new versions): never the whole folder, so a
// local copy can never overwrite a published file (installed apps check their hashes).
const uploadsFile = path.join(models, 'uploads.txt');
if (!existsSync(uploadsFile)) fail(`No existe ${uploadsFile}. Genera antes el manifiesto: npm run cdn:manifest`);
const skip = ['--files-from', uploadsFile];

const gb = manifest.models.reduce((sum, m) => sum + m.files.reduce((s, f) => s + f.size, 0), 0) / 1e9;
console.log(`\nSubiendo ${manifest.models.length} modelos (${gb.toFixed(1)} GB) a ${env.R2_BUCKET}/models …\n`);

const files = rclone(
  'copy', models, `r2:${env.R2_BUCKET}/models`,
  ...skip,
  '--checksum', '--transfers', '4', '--s3-upload-concurrency', '4', '--s3-chunk-size', '64M',
  '--header-upload', 'Cache-Control: public, max-age=31536000, immutable',
  '--progress', '--stats-one-line',
);
if (files.status !== 0) fail('La subida de los archivos no ha terminado. Vuelve a lanzar el comando: continúa donde se quedó. El manifiesto NO se ha subido.');

// Last check: every file of the manifest is on the CDN with its size.
console.log('\nComprobando que todo está en el CDN…\n');
const check = rclone('check', models, `r2:${env.R2_BUCKET}/models`, '--one-way', '--size-only', ...skip);
if (check.status !== 0) fail('Hay archivos que no coinciden en el CDN (ver arriba). Vuelve a lanzar el comando. El manifiesto NO se ha subido.');


console.log('\nArchivos subidos. Publicando el manifiesto…\n');
const published = rclone(
  'copyto', manifestFile, `r2:${env.R2_BUCKET}/models/manifest.json`,
  '--header-upload', 'Cache-Control: public, max-age=300', '--header-upload', 'Content-Type: application/json',
);
if (published.status !== 0) fail('No se ha podido subir models/manifest.json.');
console.log('\nListo: https://cdn.formax3d.app/models/manifest.json');

// --prune: everything above is checked on the CDN, so the staged copies are no longer needed. The
// next cdn:fetch does not download them again (same SHA-256 on the CDN) and cdn:manifest keeps
// their published entries. The sources records (cdn-out/sources) stay.
if (argv.includes('--prune')) {
  let freed = 0;
  for (const m of manifest.models) {
    const dir = path.join(models, m.id, m.version);
    if (!existsSync(dir)) continue;
    rmSync(dir, { recursive: true, force: true });
    freed += m.files.filter((f) => f.url.includes(`/models/${m.id}/${m.version}/`)).reduce((s, f) => s + f.size, 0);
    console.log(`Borrada la copia local de ${m.id} ${m.version}`);
  }
  console.log(`\nEspacio liberado: unos ${(freed / 1e9).toFixed(1)} GB.`);
}
