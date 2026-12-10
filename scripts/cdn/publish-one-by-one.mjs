#!/usr/bin/env node
// Publishes the models that are not on the CDN yet one at a time (B20.7): for each model it
// downloads its weights to cdn-out, writes the manifest, uploads them and deletes the local copy
// before going on to the next one. The disk only ever holds one model, so it never fills up
// (a full cdn:fetch needed ~190 GB).
//
//   npm run cdn:publish                       (every model of cdn/models.config.json not published yet)
//   npm run cdn:publish -- --only parts,motion
//   npm run cdn:publish -- --dry-run          (only says what it would do)
//
// Each step is the usual script (fetch-weights, build-manifest --only, upload-staged --prune), so
// their checks still apply: resume, sizes and SHA-256, and the manifest uploaded only after its
// files. If a step fails it stops there; running it again continues with that model (what was
// already uploaded is skipped). Models served from their origin (source: "origin") are left out.
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const argv = process.argv.slice(2);
const value = (name) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : undefined);
const staged = value('staged') ?? 'cdn-out';
const dryRun = argv.includes('--dry-run');
const onlyIds = value('only')?.split(',').map((s) => s.trim()).filter(Boolean);

const config = JSON.parse(await readFile('cdn/models.config.json', 'utf8'));
const manifest = await readFile('cdn/models/manifest.json', 'utf8').then(JSON.parse, () => ({ models: [] }));
const published = new Set(manifest.models.map((m) => `${m.id}@${m.version}`));

const unknown = (onlyIds ?? []).filter((id) => !config.models.some((m) => m.id === id));
if (unknown.length) {
  console.error(`No están en cdn/models.config.json: ${unknown.join(', ')}`);
  process.exit(1);
}
const todo = config.models.filter((m) => m.source !== 'origin' && (onlyIds ? onlyIds.includes(m.id) : !published.has(`${m.id}@${m.version}`)));
if (!todo.length) {
  console.log('No queda ningún modelo por publicar.');
  process.exit(0);
}
console.log(`Modelos que se publican, de uno en uno: ${todo.map((m) => `${m.id} ${m.version}`).join(', ')}\n`);
if (dryRun) process.exit(0);

const run = (script, args) => spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' }).status === 0;
for (const [i, m] of todo.entries()) {
  console.log(`\n=== ${i + 1}/${todo.length} · ${m.id} ${m.version} ===\n`);
  const steps = [
    ['descargar', 'scripts/cdn/fetch-weights.mjs', ['--only', m.id, '--staged', staged]],
    ['manifiesto', 'scripts/cdn/build-manifest.mjs', ['--staged', staged, '--only', m.id]],
    ['subir y borrar la copia local', 'scripts/cdn/upload-staged.mjs', ['--staged', staged, '--prune']],
  ];
  for (const [label, script, args] of steps) {
    if (!run(script, args)) {
      console.error(`\nSe ha parado en ${m.id} (${label}). Arregla el problema y vuelve a lanzar: npm run cdn:publish`);
      process.exit(1);
    }
  }
  console.log(`\n${m.id} publicado y borrado del disco. Haz commit de cdn/models/manifest.json cuando termines.`);
}
console.log('\nListo: todos los modelos están en el CDN. Haz commit de cdn/models/manifest.json.');
