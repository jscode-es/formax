#!/usr/bin/env node
// Builds the CDN's app/latest.json from the installers electron-builder produced (ADR 0030).
//
//   node scripts/cdn/build-latest.mjs --dir dist --out cdn-out
//
// Reads the version from package.json, minSupportedVersion from cdn/app.json and the notes from
// that version's section of CHANGELOG.md. Writes, under --out:
//   app/<version>/<installer>        each installer (file names without spaces)
//   app/<version>/latest.json        the candidate latest.json for this version
// Nothing is uploaded here: the workflow uploads app/<version>/ (immutable) and, when the release
// is approved, copies app/<version>/latest.json to app/latest.json.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const dir = args.dir ?? 'release';
const out = args.out ?? 'cdn-out';
const base = (args.base ?? 'https://cdn.formax3d.app').replace(/\/+$/, '');

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const version = args.version ?? pkg.version;
const app = JSON.parse(await readFile('cdn/app.json', 'utf8'));
const semver = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
if (!semver.test(version)) throw new Error(`Not a version: ${version}`);
if (!semver.test(app.minSupportedVersion)) throw new Error(`cdn/app.json: minSupportedVersion is not a version: ${app.minSupportedVersion}`);

/** Platform key of an installer, from its extension and the architecture in its name. */
function platformOf(name) {
  const arm = /arm64|aarch64/i.test(name);
  if (/\.exe$/i.test(name)) return arm ? 'windows-arm64' : 'windows-x64';
  if (/\.dmg$/i.test(name)) return arm ? 'macos-arm64' : 'macos-x64';
  if (/\.AppImage$/i.test(name)) return arm ? 'linux-arm64' : 'linux-x64';
  return null;
}

async function sha256(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

/** The section of CHANGELOG.md for this version, without its heading. */
async function notesOf(v) {
  try {
    const text = (await readFile('CHANGELOG.md', 'utf8')).replace(/\r\n/g, '\n');
    const start = text.indexOf(`## [${v}]`);
    if (start < 0) return '';
    const body = text.slice(text.indexOf('\n', start) + 1);
    const end = body.search(/^## /m);
    return (end < 0 ? body : body.slice(0, end)).trim();
  } catch {
    return '';
  }
}

const platforms = {};
const target = path.join(out, 'app', version);
await mkdir(target, { recursive: true });
for (const name of (await readdir(dir)).sort()) {
  const platform = platformOf(name);
  if (!platform) continue;
  if (!name.includes(version)) throw new Error(`${name} is not version ${version}: clean ${dir} before building`);
  if (platforms[platform]) throw new Error(`Two installers for ${platform}: ${name}`);
  const file = path.join(dir, name);
  // No spaces in what the CDN serves ("ForMax Setup 1.0.0.exe" → "ForMax-Setup-1.0.0.exe").
  const served = name.replace(/\s+/g, '-');
  await copyFile(file, path.join(target, served));
  platforms[platform] = { url: `${base}/app/${version}/${encodeURIComponent(served)}`, size: (await stat(file)).size, sha256: await sha256(file) };
  console.log(`${platform}: ${served} (${platforms[platform].size} bytes)`);
}
if (!Object.keys(platforms).length) throw new Error(`No installers (.exe, .dmg, .AppImage) in ${dir}`);

const latest = { version, minSupportedVersion: app.minSupportedVersion, publishedAt: new Date().toISOString(), notes: await notesOf(version), platforms };
await writeFile(path.join(target, 'latest.json'), `${JSON.stringify(latest, null, 2)}\n`);
console.log(`latest.json for ${version}: ${Object.keys(platforms).join(', ')}`);
