#!/usr/bin/env node
// Builds cdn/models/manifest.json (ADR 0030): hashes the model files on this computer and writes
// the manifest the app reads from https://cdn.formax3d.app/models/manifest.json.
//
//   node scripts/cdn/build-manifest.mjs --weights "<userData>/ai/weights" [--upload]
//   node scripts/cdn/build-manifest.mjs --staged cdn-out
//
// --staged: for uploading by hand. The files are read from <dir>/models/<id>/<version>/…, the
// same layout the CDN has (copy the weight folders there first), and the manifest is also
// written to <dir>/models/manifest.json so the whole folder can be uploaded as it is. Models
// whose folder is empty keep their published entry, or are left out when they have none yet.
//
// What goes in comes from cdn/models.config.json: per model, its version and the weight folders
// (relative to the weights folder, the same layout the app uses) the CDN serves. Each file is
// published once at models/<id>/<version>/<path> and never changes afterwards.
//
// The weights are several GB and are not in git, so this runs where the files are (a computer
// with the models installed), not in GitHub Actions. The workflow only checks that every file of
// the committed manifest is on the CDN with the right size, and then publishes the manifest.
//
// --upload sends the files that are not on the CDN yet with the AWS CLI (R2 is S3-compatible).
// It needs: R2_BUCKET, R2_ENDPOINT (https://<account>.r2.cloudflarestorage.com) and the
// AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY of an R2 token.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const value = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const staged = value('staged');
const weights = value('weights');
const base = value('base', 'https://cdn.formax3d.app').replace(/\/+$/, '');
const outFile = value('out', 'cdn/models/manifest.json');
if (!weights && !staged) {
  console.error('usage: node scripts/cdn/build-manifest.mjs --weights <weights folder> [--upload] [--only <id>]\n       node scripts/cdn/build-manifest.mjs --staged <folder with the CDN layout>');
  process.exit(1);
}

const config = JSON.parse(await readFile('cdn/models.config.json', 'utf8'));
const only = value('only');
const previous = await readFile(outFile, 'utf8').then(JSON.parse, () => ({ schema: 1, models: [] }));

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file, { highWaterMark: 1 << 20 }), hash);
  return hash.digest('hex');
}

/** Where the weight folders of a model are: the app's weights folder, or its folder in the staged CDN layout. */
const rootOf = (m) => (staged ? path.join(staged, 'models', m.id, m.version) : weights);

/** Files under a folder, as paths relative to `root` (forward slashes). A missing folder has none. */
async function walk(root, folder) {
  const out = [];
  const entries = await readdir(path.join(root, folder), { withFileTypes: true }).catch((err) => {
    if (staged && err.code === 'ENOENT') return [];
    throw err;
  });
  for (const entry of entries) {
    const rel = `${folder}/${entry.name}`;
    // Hugging Face bookkeeping and partial downloads are not part of the model.
    if (entry.name === '.cache' || entry.name === '.git' || entry.name === '.gitkeep' || entry.name.endsWith('.part') || entry.name.endsWith('.lock')) continue;
    if (entry.isDirectory()) out.push(...(await walk(root, rel)));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

const matches = (file, patterns) => !patterns?.length || patterns.some((p) => new RegExp(`^${p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(file));
const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

const models = [];
const uploads = [];
for (const m of config.models) {
  if (only && m.id !== only) {
    // Models not rebuilt keep their published entry as it is.
    const kept = previous.models.find((x) => x.id === m.id);
    if (kept) models.push(kept);
    continue;
  }
  const files = [];
  for (const folder of m.folders) {
    const name = typeof folder === 'string' ? folder : folder.path;
    const include = typeof folder === 'string' ? null : folder.include;
    for (const rel of (await walk(rootOf(m), name)).sort()) {
      if (!matches(rel.slice(name.length + 1), include)) continue;
      const local = path.join(rootOf(m), rel);
      const key = `models/${m.id}/${m.version}/${rel}`;
      process.stdout.write(`hashing ${rel}…\r`);
      files.push({ path: rel, url: `${base}/${encodePath(key)}`, size: (await stat(local)).size, sha256: await sha256(local) });
      uploads.push({ local, key, size: files.at(-1).size });
    }
  }
  if (staged && !files.length) {
    // A model already on the CDN stays in the manifest even when its folder was emptied after the
    // upload: dropping it would make the app think it is not on the CDN any more.
    const published = previous.models.find((x) => x.id === m.id && x.version === m.version);
    if (published) {
      models.push(published);
      console.log(`${m.id} ${m.version}: no local files, kept as published`.padEnd(60));
    } else console.log(`${m.id} ${m.version}: no files in ${path.join(staged, 'models', m.id, m.version)} yet, left out`.padEnd(60));
    continue;
  }
  // Published files never change: the same version must keep the same hashes.
  const before = previous.models.find((x) => x.id === m.id && x.version === m.version);
  for (const f of files) {
    const old = before?.files.find((x) => x.path === f.path);
    if (old && old.sha256 !== f.sha256) throw new Error(`${m.id} ${m.version}: ${f.path} changed. Raise "version" in cdn/models.config.json instead of replacing a published file.`);
  }
  models.push({ id: m.id, name: m.name, version: m.version, required: m.required === true, ...(m.minAppVersion ? { minAppVersion: m.minAppVersion } : {}), files });
  console.log(`${m.id} ${m.version}: ${files.length} files, ${(files.reduce((s, f) => s + f.size, 0) / 1e9).toFixed(2)} GB`.padEnd(60));
}

if (staged && !models.length) {
  // An empty manifest must never be written (or published): it would tell the app there are no models.
  console.error(`\nNothing to do: the model folders under ${path.join(staged, 'models')} are empty.\nCopy the weight folders there first (see ${path.join(staged, 'LEEME.txt')}) and run this again.`);
  process.exit(1);
}
await mkdir(path.dirname(outFile), { recursive: true });
await writeFile(outFile, `${JSON.stringify({ schema: 1, models }, null, 2)}\n`);
console.log(`${outFile}: ${models.length} models`);
if (staged) {
  await mkdir(path.join(staged, 'models'), { recursive: true });
  await writeFile(path.join(staged, 'models', 'manifest.json'), `${JSON.stringify({ schema: 1, models }, null, 2)}\n`);
  console.log(`${path.join(staged, 'models', 'manifest.json')}: ready to upload (after the model files)`);
}

if (flag('upload')) {
  const { R2_BUCKET: bucket, R2_ENDPOINT: endpoint } = process.env;
  if (!bucket || !endpoint) throw new Error('--upload needs R2_BUCKET and R2_ENDPOINT (and the AWS_* keys of an R2 token)');
  const aws = (...a) => execFileSync('aws', [...a, '--endpoint-url', endpoint], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  for (const u of uploads) {
    // Already there with the same size: published files are never replaced.
    let remote = null;
    try {
      remote = JSON.parse(aws('s3api', 'head-object', '--bucket', bucket, '--key', u.key)).ContentLength;
    } catch { /* not uploaded yet */ }
    if (remote === u.size) continue;
    if (remote !== null) throw new Error(`${u.key} is on the CDN with another size (${remote}). Raise the model version.`);
    console.log(`uploading ${u.key}`);
    execFileSync('aws', ['s3', 'cp', u.local, `s3://${bucket}/${u.key}`, '--endpoint-url', endpoint, '--cache-control', 'public, max-age=31536000, immutable', '--only-show-errors'], { stdio: 'inherit' });
  }
  console.log('Files uploaded. Commit cdn/models/manifest.json: the workflow publishes it.');
}
