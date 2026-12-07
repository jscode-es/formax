import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LANGUAGES } from '@shared/i18n/languages'

type Tree = { [key: string]: string | Tree }
const load = (lng: string) => JSON.parse(readFileSync(`src/i18n/locales/${lng}/common.json`, 'utf8')) as Tree
const flatten = (node: Tree, prefix = '', out: Record<string, string> = {}) => {
  for (const [k, v] of Object.entries(node)) typeof v === 'string' ? (out[prefix + k] = v) : flatten(v, `${prefix}${k}.`, out)
  return out
}
const placeholders = (s: string) => [...new Set([...s.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]))].sort()
const en = flatten(load('en'))

describe('interface languages', () => {
  for (const { code } of LANGUAGES) {
    it(`${code} has every English string, with the same placeholders`, () => {
      const t = flatten(load(code))
      const missing = Object.keys(en).filter((k) => !(k in t))
      expect(missing).toEqual([])
      const wrong = Object.keys(en).filter((k) => JSON.stringify(placeholders(t[k]!)) !== JSON.stringify(placeholders(en[k]!)))
      expect(wrong).toEqual([])
      expect(Object.values(t).filter((v) => !v.trim())).toEqual([])
    })
  }
})
