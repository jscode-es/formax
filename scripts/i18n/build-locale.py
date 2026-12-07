#!/usr/bin/env python3
"""
Builds src/i18n/locales/<lang>/common.json from a translation of the English strings.

  python3 scripts/i18n/build-locale.py <lang> <translation.tsv>

The TSV has one line per English string, in the order of the English file:
  <index>\t<text>            (\\n stands for a line break)
Extra plural forms of a plural key (languages with more than one/other, e.g. Russian):
  <index>:<form>\t<text>     (index of the key's _other line; form = zero, two, few or many)

Checks that every string is there and keeps the same {{placeholders}}. Plural forms the
language needs and the translation does not give are copied from _other.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
lang, tsv = sys.argv[1], Path(sys.argv[2])
en = json.loads((ROOT / 'src/i18n/locales/en/common.json').read_text(encoding='utf-8'))

flat = []
def walk(node, prefix=''):
    for k, v in node.items():
        if isinstance(v, dict): walk(v, prefix + k + '.')
        else: flat.append((prefix + k, v))
walk(en)

PLURAL = ('zero', 'one', 'two', 'few', 'many', 'other')
values, extra, errors = {}, {}, []
for n, line in enumerate(tsv.read_text(encoding='utf-8').splitlines(), 1):
    if not line.strip(): continue
    if '\t' not in line:
        errors.append(f'line {n}: no tab'); continue
    head, text = line.split('\t', 1)
    text = text.replace('\\n', '\n').strip()
    m = re.fullmatch(r'(\d+)(?::(zero|two|few|many))?', head.strip())
    if not m:
        errors.append(f'line {n}: bad index {head!r}'); continue
    i = int(m.group(1))
    if i >= len(flat):
        errors.append(f'line {n}: index {i} out of range'); continue
    if m.group(2): extra[(i, m.group(2))] = text
    else: values[i] = text

ph = lambda s: sorted(set(re.findall(r'\{\{\s*([\w.]+)\s*\}\}', s)))
for i, (key, src) in enumerate(flat):
    if i not in values: errors.append(f'missing {i} ({key})'); continue
    if not values[i]: errors.append(f'empty {i} ({key})')
    if ph(values[i]) != ph(src): errors.append(f'placeholders differ at {i} ({key}): {ph(src)} vs {ph(values[i])}')
for (i, form), text in extra.items():
    if not flat[i][0].endswith('_other'): errors.append(f'{i}:{form} is not an _other key ({flat[i][0]})')
    elif ph(text) != ph(flat[i][1]): errors.append(f'placeholders differ at {i}:{form}')
if errors:
    print('\n'.join(errors[:60])); print(f'{len(errors)} problem(s): nothing written'); sys.exit(1)

out = {}
def put(key, value):
    node = out
    parts = key.split('.')
    for p in parts[:-1]: node = node.setdefault(p, {})
    node[parts[-1]] = value

for i, (key, _) in enumerate(flat):
    put(key, values[i])
    base, _, form = key.rpartition('_')
    if form == 'other':
        for f in ('two', 'few', 'many'):
            put(f'{base}_{f}', extra.get((i, f), values[i]))
        if (i, 'zero') in extra: put(f'{base}_zero', extra[(i, 'zero')])

dest = ROOT / 'src/i18n/locales' / lang / 'common.json'
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(f'{dest.relative_to(ROOT)}: {len(flat)} strings, {len(extra)} extra plural forms')
