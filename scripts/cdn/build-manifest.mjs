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
    // Files the engines write next to the weights (formax_*.json: local paths of the machine that ran them).
    if (entry.name.startsWith('formax_')) continue;
    if (entry.isDirectory()) out.push(...(await walk(root, rel)));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

const matches = (file, patterns) => !patterns?.length || patterns.some((p) => new RegExp(`^${p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(file));
const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

const models = [];
const uploads = [];
// B20.3: a file with the same content as one already published (or already in this run, in another
// model) reuses its URL and is not uploaded again: R2 keeps one copy of SDXL, TRELLIS.2, DINOv3…
const published = new Map();
for (const m of previous.models) for (const f of m.files) if (!published.has(`${f.sha256}:${f.size}`)) published.set(`${f.sha256}:${f.size}`, f.url);
const duplicates = [];
for (const m of config.models) {
  if (only && m.id !== only) {
    // Models not rebuilt keep their published entry as it is.
    const kept = previous.models.find((x) => x.id === m.id);
    if (kept) models.push(kept);
    continue;
  }
  // A published version never changes (ADR 0030): installed apps verify its files by their hash. It is
  // kept exactly as published, whatever is on disk now (the source on Hugging Face may have moved
  // on). Changing what a model publishes means raising its version.
  const publishedVersion = previous.models.find((x) => x.id === m.id && x.version === m.version);
  if (publishedVersion && !flag('rebuild')) {
    const folders = m.folders.map((f) => (typeof f === 'string' ? f : f.path).replace(/\/+$/, ''));
    const missing = m.source === 'origin' ? [] : folders.filter((f) => !publishedVersion.files.some((x) => x.path.startsWith(`${f}/`)));
    if (missing.length) throw new Error(`${m.id} ${m.version} is published without ${missing.join(', ')}. Raise "version" in cdn/models.config.json.`);
    models.push(publishedVersion);
    console.log(`${m.id} ${m.version}: already published, kept as it is`.padEnd(60));
    continue;
  }
  if (m.source === 'origin') {
    // Not hosted (ADR 0047): announced with no files, the app downloads it from its origin.
    models.push({ id: m.id, name: m.name, version: m.version, required: m.required === true, ...(m.minAppVersion ? { minAppVersion: m.minAppVersion } : {}), source: 'origin', files: [] });
    console.log(`${m.id} ${m.version}: from its origin (not hosted)`.padEnd(60));
    continue;
  }
  const files = [];
  for (const folder of m.folders) {
    const name = typeof folder === 'string' ? folder : folder.path;
    const include = typeof folder === 'string' ? null : folder.include;
    for (const rel of (await walk(rootOf(m), name)).sort()) {
      const inside = rel.slice(name.length + 1);
      // LICENSE* and NOTICE* at the folder root always go with the weights (ADR 0047).
      if (!matches(inside, include) && !(!inside.includes('/') && /^(LICENSE|NOTICE)/i.test(inside))) continue;
      const local = path.join(rootOf(m), rel);
      const key = `models/${m.id}/${m.version}/${rel}`;
      process.stdout.write(`hashing ${rel}…\r`);
      const size = (await stat(local)).size;
      const hash = await sha256(local);
      const own = `${base}/${encodePath(key)}`;
      const same = published.get(`${hash}:${size}`);
      // The model's own key stays its own (a re-run must not point a file at itself as a duplicate).
      const url = same && same !== own ? same : own;
      files.push({ path: rel, url, size, sha256: hash });
      if (url === own) {
        published.set(`${hash}:${size}`, own);
        uploads.push({ local, key, size });
      } else duplicates.push(`${m.id}/${m.version}/${rel}`);
    }
  }
  // Files cdn:fetch did not download because the CDN already has them (same SHA-256 and size): they
  // come from its sources record and keep the published URL. Nothing to hash or upload.
  if (staged) {
    const record = JSON.parse(await readFile(path.join(staged, 'sources', `${m.id}-${m.version}.json`), 'utf8').catch(() => 'null'));
    for (const src of record?.sources ?? []) {
      for (const f of src.files ?? []) {
        if (typeof f !== 'object') continue;
        const rel = `${src.folder}/${f.path}`;
        if (files.some((x) => x.path === rel)) continue;
        const url = f.sha256 ? published.get(`${f.sha256}:${f.size}`) : undefined;
        if (!url) throw new Error(`${m.id} ${m.version}: ${rel} is not in ${path.join(staged, 'models')} nor on the CDN. Run npm run cdn:fetch -- --only ${m.id} again.`);
        files.push({ path: rel, url, size: f.size, sha256: f.sha256 });
      }
    }
    files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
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
if (duplicates.length) console.log(`${duplicates.length} files reuse a copy already on the CDN (not uploaded again)`);
await mkdir(path.dirname(outFile), { recursive: true });
await writeFile(outFile, `${JSON.stringify({ schema: 1, models }, null, 2)}\n`);
console.log(`${outFile}: ${models.length} models`);
if (staged) {
  await mkdir(path.join(staged, 'models'), { recursive: true });
  await writeFile(path.join(staged, 'models', 'manifest.json'), `${JSON.stringify({ schema: 1, models }, null, 2)}\n`);
  // upload-staged.mjs sends exactly these (rclone --files-from, paths relative to models/): new files
  // of new versions. Never anything else in the folder, so a published file cannot be overwritten.
  const list = uploads.map((u) => u.key.replace(/^models\//, ''));
  await writeFile(path.join(staged, 'models', 'uploads.txt'), list.join('\n') + (list.length ? '\n' : ''));
  console.log(`${list.length} new files to upload (${(uploads.reduce((sum, u) => sum + u.size, 0) / 1e9).toFixed(1)} GB)`);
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
