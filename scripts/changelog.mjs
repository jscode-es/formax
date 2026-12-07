#!/usr/bin/env node
// Builds a CHANGELOG section from Conventional Commits since the last v* tag.
// Usage: node scripts/changelog.mjs <version>   (prepends the section to CHANGELOG.md)
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const version = process.argv[2];
if (!version) { console.error('usage: node scripts/changelog.mjs <version>'); process.exit(1); }

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
let range = 'HEAD';
try { range = `${git('describe', '--tags', '--abbrev=0', '--match', 'v*')}..HEAD`; } catch { /* first release */ }

const groups = { feat: 'Funcionalidades', fix: 'Correcciones', perf: 'Rendimiento', refactor: 'Refactorización' };
const items = Object.fromEntries(Object.keys(groups).map((k) => [k, []]));
for (const line of git('log', '--no-merges', '--reverse', '--format=%h %s', range).split('\n')) {
  const m = /^(\w+) (\w+)(?:\(([^)]+)\))?!?: (.+)$/.exec(line);
  if (!m || !items[m[2]]) continue;
  const [, hash, type, scope, subject] = m;
  items[type].push(`- ${scope ? `**${scope}:** ` : ''}${subject} (\`${hash}\`)`);
}

const date = new Date().toISOString().slice(0, 10);
let section = `## [${version}] - ${date}\n`;
for (const [type, title] of Object.entries(groups)) {
  if (items[type].length) section += `\n### ${title}\n\n${items[type].join('\n')}\n`;
}

const header = '# Changelog\n\nCambios notables de ForMax. Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y versiones [SemVer](https://semver.org/lang/es/). Se genera con `node scripts/changelog.mjs <versión>` a partir de los commits.\n';
const previous = existsSync('CHANGELOG.md') ? readFileSync('CHANGELOG.md', 'utf8').replace(/^# Changelog[\s\S]*?\n(?=## )/, '') : '';
const rest = previous.startsWith(`## [${version}]`) ? previous.replace(/^## [^\n]*\n[\s\S]*?(?=\n## |$)/, '').trimStart() : previous;
writeFileSync('CHANGELOG.md', `${header}\n${section}${rest ? `\n${rest}` : ''}`);
console.log(`CHANGELOG.md: ${version} (${Object.values(items).flat().length} entries)`);
