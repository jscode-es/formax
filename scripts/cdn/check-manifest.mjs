#!/usr/bin/env node
// Checks that every file of cdn/models/manifest.json is on the CDN with the size the manifest
// says (ADR 0030). The workflow runs it before publishing the manifest, so the app is never
// pointed at a file that is not there.
//
//   node scripts/cdn/check-manifest.mjs [cdn/models/manifest.json]
import { readFile } from 'node:fs/promises';

const file = process.argv[2] ?? 'cdn/models/manifest.json';
const manifest = JSON.parse(await readFile(file, 'utf8'));
if (manifest.schema !== 1 || !Array.isArray(manifest.models)) throw new Error(`${file}: not a schema 1 manifest`);

const files = manifest.models.flatMap((m) => m.files.map((f) => ({ ...f, model: m.id })));
const problems = [];
let next = 0;
async function worker() {
  while (next < files.length) {
    const f = files[next++];
    try {
      const res = await fetch(f.url, { method: 'HEAD' });
      const size = Number(res.headers.get('content-length'));
      if (!res.ok) problems.push(`${f.model}: ${f.path} → HTTP ${res.status}`);
      else if (size !== f.size) problems.push(`${f.model}: ${f.path} → ${size} bytes on the CDN, ${f.size} in the manifest`);
    } catch (err) {
      problems.push(`${f.model}: ${f.path} → ${err.message}`);
    }
  }
}
await Promise.all(Array.from({ length: 8 }, worker));

if (problems.length) {
  console.error(`${problems.length} of ${files.length} files are not right on the CDN:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`${files.length} files of ${manifest.models.length} models are on the CDN.`);
