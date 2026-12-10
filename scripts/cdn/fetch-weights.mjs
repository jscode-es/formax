#!/usr/bin/env node
// Downloads from Hugging Face exactly the weight files each model needs and stages them for the
// CDN (ADR 0047). Only the maintainer runs this, with his own token: the app never talks to
// Hugging Face and its users never need a token.
//
//   HF_TOKEN=hf_… node scripts/cdn/fetch-weights.mjs [--only <cdn id>] [--staged cdn-out] [--dry-run]
//   (the token can also be HF_TOKEN=… in .env.cdn, or the one `huggingface-cli login` saved)
//   npm run cdn:fetch -- --only shape-max-2
//
// What is downloaded comes from cdn/models.config.json (a unit test keeps it equal to the
// recipes): per model, its folders with their repository and file patterns. Files land in
// <staged>/models/<id>/<version>/<folder>/<file>, the CDN layout, so the next steps are:
//
//   npm run cdn:manifest   (hashes, reuses files already published, writes the manifest)
//   npm run cdn:upload     (sends the new files with rclone, then the manifest)
//
// Each repository is pinned to the commit "main" points at when the run starts, recorded in
// <staged>/sources/<id>-<version>.json (where each file came from, for licences and audits).
// LICENSE* and NOTICE* files at the root of a repository always go with its weights.
// Downloads resume (.part files) and are checked by size, and by SHA-256 for files Hugging Face
// stores in LFS. A file another model of this run already downloaded is copied, not fetched again.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, link, mkdir, readdir, readFile, rename, stat, statfs, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const argv = process.argv.slice(2);
const value = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const staged = value('staged', 'cdn-out');
const only = value('only');
const dryRun = argv.includes('--dry-run');
const HF = 'https://huggingface.co';

const fail = (message) => {
  console.error(`\n${message}`);
  process.exit(1);
};
// The maintainer's token: the same environment variables the app used to read, then HF_TOKEN in
// .env.cdn (next to the R2 keys), then the one `huggingface-cli login` saves.
const ENV_NAMES = ['HF_TOKEN', 'HUGGING_FACE_HUB_TOKEN', 'HUGGINGFASE_PERSONAL_TOKEN', 'HUGGINGFACE_PERSONAL_TOKEN'];
async function findToken() {
  for (const name of ENV_NAMES) if (process.env[name]?.trim()) return { token: process.env[name].trim(), from: name };
  const envCdn = await readFile('.env.cdn', 'utf8').catch(() => '');
  const line = envCdn.split(/\r?\n/).find((l) => /^\s*HF_TOKEN\s*=/.test(l));
  const fromFile = line?.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
  if (fromFile) return { token: fromFile, from: '.env.cdn' };
  const home = process.env.HF_HOME || path.join(os.homedir(), '.cache', 'huggingface');
  const cli = (await readFile(path.join(home, 'token'), 'utf8').catch(() => '')).trim();
  if (cli) return { token: cli, from: 'huggingface-cli login' };
  return { token: '', from: '' };
}
const { token, from } = await findToken();

const config = JSON.parse(await readFile('cdn/models.config.json', 'utf8'));
const models = config.models.filter((m) => !only || m.id === only);
if (!models.length) fail(`No hay ningún modelo "${only}" en cdn/models.config.json.`);

const headers = token ? { Authorization: `Bearer ${token}` } : {};
if (!token) console.warn('Aviso: no encuentro tu token de Hugging Face (HF_TOKEN, .env.cdn o huggingface-cli login). Los repositorios restringidos, como DINOv3, fallarán.\n');
else {
  const res = await fetch(`${HF}/api/whoami-v2`, { headers });
  if (!res.ok) fail(`El token de Hugging Face (${from}) no es válido (HTTP ${res.status}). Crea uno de lectura en https://huggingface.co/settings/tokens.`);
  const who = await res.json();
  console.log(`Descargando como ${who.name} (token de ${from}).\n`);
}
const api = (type) => (type === 'dataset' ? 'datasets' : 'models');
// Same matching as build-manifest.mjs and Hugging Face's allow_patterns: '*' also matches '/'.
const glob = (p) => new RegExp(`^${p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
const isLicense = (file) => !file.includes('/') && /^(LICENSE|NOTICE)/i.test(file);
const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

async function getJson(url) {
  const res = await fetch(url, { headers });
  if (res.status === 401 || res.status === 403) fail(`Hugging Face ha denegado ${url} (${res.status}). Acepta la licencia del repositorio con tu cuenta y usa un HF_TOKEN con permiso de lectura.`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return { json: await res.json(), link: res.headers.get('link') };
}

/** Commit "main" points at, so the listing and every download come from the same revision. */
async function pinnedCommit(repo, type) {
  const { json } = await getJson(`${HF}/api/${api(type)}/${repo}/revision/main`);
  if (typeof json.sha !== 'string') throw new Error(`${repo}: no commit for main`);
  return json.sha;
}

/** Every file of the repository at that commit: path, size and (LFS files) SHA-256. */
async function listFiles(repo, type, commit) {
  const files = [];
  let url = `${HF}/api/${api(type)}/${repo}/tree/${commit}?recursive=true&expand=false`;
  while (url) {
    const { json, link } = await getJson(url);
    for (const e of json) if (e.type === 'file') files.push({ path: e.path, size: e.lfs?.size ?? e.size, sha256: e.lfs?.oid ?? null });
    url = /<([^>]+)>;\s*rel="next"/.exec(link ?? '')?.[1] ?? null;
  }
  return files;
}

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file, { highWaterMark: 1 << 20 }), hash);
  return hash.digest('hex');
}

const sizeOf = (file) => stat(file).then((s) => s.size, () => -1);
const gb = (bytes) => `${(bytes / 1e9).toFixed(1)} GB`;

// Disk the maintainer needs (B20.3): files already on the CDN are never downloaded again (Hugging
// Face gives the SHA-256 of LFS files before downloading; build-manifest.mjs reuses their URL from
// the sources record), and a file another model already has on disk is hard-linked, not copied.
const publishedManifest = JSON.parse(await readFile('cdn/models/manifest.json', 'utf8').catch(() => '{"models":[]}'));
const onCdn = new Map();
for (const pm of publishedManifest.models ?? []) for (const f of pm.files ?? []) onCdn.set(`${f.sha256}:${f.size}`, f.url);
/** Files on disk in the staged folder, by SHA-256 and size (from earlier runs' records and this run). */
const onDisk = new Map();
for (const name of await readdir(path.join(staged, 'sources')).catch(() => [])) {
  const rec = JSON.parse(await readFile(path.join(staged, 'sources', name), 'utf8').catch(() => '{}'));
  for (const src of rec.sources ?? []) for (const f of src.files ?? []) {
    if (typeof f !== 'object' || !f.sha256) continue;
    const local = path.join(staged, 'models', rec.id, rec.version, ...src.folder.split('/'), ...f.path.split('/'));
    if ((await sizeOf(local)) === f.size) onDisk.set(`${f.sha256}:${f.size}`, local);
  }
}

/** Hard link (same disk, no extra space), else a copy. */
async function linkOrCopy(from, to) {
  await mkdir(path.dirname(to), { recursive: true });
  try {
    await link(from, to);
  } catch {
    await copyFile(from, to);
  }
}

/** Stops before the disk fills up (keeps 2 GB free). */
async function ensureSpace(dir, bytes) {
  await mkdir(dir, { recursive: true });
  const fs = await statfs(dir).catch(() => null);
  if (!fs) return;
  const free = fs.bavail * fs.bsize;
  if (free < bytes + 2e9) {
    fail(
      `No queda espacio en el disco de ${path.resolve(staged)}: hacen falta ${gb(bytes)} y quedan ${gb(free)} libres.\n` +
        'Sube lo que ya está descargado y libera su copia local (npm run cdn:manifest y npm run cdn:upload -- --prune),\n' +
        'o usa una carpeta en otro disco: npm run cdn:fetch -- --staged D:/cdn-out (y lo mismo en cdn:manifest y cdn:upload).',
    );
  }
}

async function download(url, dest, expected) {
  await mkdir(path.dirname(dest), { recursive: true });
  if ((await sizeOf(dest)) === expected.size && (!expected.sha256 || (await sha256(dest)) === expected.sha256)) return 'ok';
  const part = `${dest}.part`;
  for (let attempt = 1; ; attempt++) {
    try {
      const have = Math.max(0, await sizeOf(part));
      const res = await fetch(url, { headers: { ...headers, ...(have ? { Range: `bytes=${have}-` } : {}) } });
      if (res.status === 416) {
        // The .part is complete (or longer): check it below.
      } else if (res.status === 401 || res.status === 403) {
        const detail = (await res.text().catch(() => '')).slice(0, 300).trim();
        fail(
          `Hugging Face ha denegado la descarga (${res.status}): ${url}\n${detail ? `${detail}\n` : ''}` +
            (token
              ? 'Comprueba en la página del repositorio que tu cuenta tiene acceso concedido (los restringidos, como DINOv3, piden aceptar la licencia y esperar la aprobación) y que el token puede leer repositorios restringidos («Read access to contents of all public gated repos» si es de grano fino).'
              : 'No se ha enviado ningún token: define HF_TOKEN (o HF_TOKEN=… en .env.cdn) y vuelve a lanzarlo.'),
        );
      } else if (!res.ok) throw new Error(`HTTP ${res.status}`);
      else {
        const append = res.status === 206 && have > 0;
        await pipeline(Readable.fromWeb(res.body), createWriteStream(part, { flags: append ? 'a' : 'w' }));
      }
      if ((await sizeOf(part)) !== expected.size) throw new Error(`size ${await sizeOf(part)} ≠ ${expected.size}`);
      if (expected.sha256 && (await sha256(part)) !== expected.sha256) {
        await writeFile(part, '');
        throw new Error('SHA-256 does not match');
      }
      await rename(part, dest);
      return 'downloaded';
    } catch (err) {
      if (err.code === 'ENOSPC') fail(`El disco se ha llenado al descargar ${url}. Libera espacio (npm run cdn:upload -- --prune sube y borra lo ya subido) y vuelve a lanzarlo: continúa donde se quedó.`);
      if (attempt >= 4) throw new Error(`${url}: ${err.message}`);
      console.warn(`  reintento ${attempt}: ${err.message}`);
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
}

let total = 0;
for (const m of models) {
  if (m.source === 'origin') {
    console.log(`\n${m.name} (${m.id}): se descarga de su origen, no se aloja en el CDN`);
    continue;
  }
  // A published version is immutable (build-manifest.mjs keeps it as it is): nothing to download.
  if ((publishedManifest.models ?? []).some((pm) => pm.id === m.id && pm.version === m.version)) {
    console.log(`\n${m.name} (${m.id} ${m.version}): ya publicado, no se descarga`);
    continue;
  }
  console.log(`\n${m.name} (${m.id} ${m.version})`);
  const root = path.join(staged, 'models', m.id, m.version);
  const sources = [];
  for (const folder of m.folders) {
    const repo = folder.repo ?? folder.path;
    const commit = await pinnedCommit(repo, folder.repoType);
    const include = folder.include?.map(glob);
    const wanted = (await listFiles(repo, folder.repoType, commit)).filter((f) => !include || include.some((re) => re.test(f.path)) || isLicense(f.path));
    if (!wanted.length) fail(`${repo}@${commit.slice(0, 8)}: ningún archivo coincide con ${JSON.stringify(folder.include)}. ¿Ha cambiado el repositorio?`);
    const bytes = wanted.reduce((s, f) => s + f.size, 0);
    total += bytes;
    console.log(`  ${repo}@${commit.slice(0, 8)} → ${folder.path}: ${wanted.length} archivos, ${(bytes / 1e9).toFixed(2)} GB`);
    // Every file with its size and (LFS) SHA-256: build-manifest.mjs uses them for files that stay on the CDN only.
    // Small files (not in LFS) have no SHA-256 on Hugging Face: it is computed once they are on disk.
    const record = { folder: folder.path, repo, ...(folder.repoType ? { repoType: folder.repoType } : {}), commit, files: wanted.map((f) => ({ path: f.path, size: f.size, ...(f.sha256 ? { sha256: f.sha256 } : {}) })) };
    sources.push(record);
    if (dryRun) continue;
    for (const [i, f] of wanted.entries()) {
      const dest = path.join(root, ...folder.path.split('/'), ...f.path.split('/'));
      const id = f.sha256 ? `${f.sha256}:${f.size}` : null;
      if ((await sizeOf(dest)) !== f.size) {
        if (id && onCdn.has(id)) {
          console.log(`  ✓ ${f.path} (ya está en el CDN, no se descarga)`);
          continue;
        }
        const local = id ? onDisk.get(id) : undefined;
        if (local && local !== dest) {
          await linkOrCopy(local, dest);
          console.log(`  = ${f.path} (enlace a la copia de otro modelo)`);
          continue;
        }
        await ensureSpace(path.dirname(dest), f.size);
      }
      process.stdout.write(`  ↓ ${f.path} (${(f.size / 1e6).toFixed(0)} MB)…`);
      const url = `${HF}/${folder.repoType === 'dataset' ? 'datasets/' : ''}${repo}/resolve/${commit}/${encodePath(f.path)}`;
      const result = await download(url, dest, f);
      process.stdout.write(result === 'ok' ? ' ya estaba\n' : ' ok\n');
      if (id) onDisk.set(id, dest);
      else record.files[i].sha256 = await sha256(dest);
    }
  }
  if (!dryRun) {
    await mkdir(path.join(staged, 'sources'), { recursive: true });
    await writeFile(path.join(staged, 'sources', `${m.id}-${m.version}.json`), `${JSON.stringify({ id: m.id, version: m.version, fetchedAt: new Date().toISOString(), sources }, null, 2)}\n`);
  }
}
console.log(`\n${dryRun ? 'Se descargarían' : 'Listo'}: ${(total / 1e9).toFixed(1)} GB en ${path.join(staged, 'models')}.`);
if (!dryRun) console.log('Siguiente paso: npm run cdn:manifest y después npm run cdn:upload.');
