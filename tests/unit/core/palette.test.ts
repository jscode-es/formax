import { describe, expect, it } from 'vitest'
import { fuzzyMatch, normalize } from '@/lib/commands/fuzzy'
import { rankEntries } from '@/lib/commands/palette-rank'

const entries = [
  { id: 'a', label: 'Exportar', group: 'Archivo' },
  { id: 'b', label: 'Mapa expandido', group: 'UV' },
  { id: 'c', label: 'Ir a: Diseño 2D', group: 'Espacios de trabajo', keywords: 'design-2d' },
  { id: 'd', label: 'Guardar como…', group: 'Archivo' },
  { id: 'e', label: 'Exportar plantilla UV', group: 'UV y texturas' },
]

describe('fuzzy matching', () => {
  it('ignores case and accents', () => {
    expect(normalize('Diseño ÁRBOL')).toBe('diseno arbol')
    expect(fuzzyMatch('diseno', 'Ir a: Diseño 2D')).not.toBeNull()
  })

  it('matches subsequences and rejects missing letters', () => {
    expect(fuzzyMatch('gdc', 'Guardar como…')).not.toBeNull()
    expect(fuzzyMatch('xyz', 'Guardar como…')).toBeNull()
  })

  it('requires every word', () => {
    expect(fuzzyMatch('exp uv', 'Exportar plantilla UV')).not.toBeNull()
    expect(fuzzyMatch('exp zz', 'Exportar plantilla UV')).toBeNull()
  })

  it('returns highlight indices inside the label', () => {
    expect(fuzzyMatch('exp', 'Exportar')!.indices).toEqual([0, 1, 2])
    const m = fuzzyMatch('diseño', 'Ir a: Diseño 2D')!
    expect(m.indices).toEqual([6, 7, 8, 9, 10, 11])
  })
})

describe('palette ranking', () => {
  it('ranks word-start and shorter labels first', () => {
    const ids = rankEntries(entries, 'exp', []).map((r) => r.entry.id)
    expect(ids.slice(0, 2)).toEqual(['a', 'e'])
    expect(ids).toContain('b')
  })

  it('finds entries by group or keywords at a lower rank', () => {
    expect(rankEntries(entries, 'design', []).map((r) => r.entry.id)).toEqual(['c'])
    const archivo = rankEntries(entries, 'archivo', []).map((r) => r.entry.id)
    expect(archivo.sort()).toEqual(['a', 'd'])
  })

  it('shows recently used first when the query is empty', () => {
    const r = rankEntries(entries, '', ['d', 'missing', 'b'])
    expect(r.map((x) => x.entry.id)).toEqual(['d', 'b', 'a', 'c', 'e'])
    expect(r[0]!.recent).toBe(true)
    expect(r[2]!.recent).toBe(false)
  })

  it('gives recently used entries a bonus between similar matches', () => {
    expect(rankEntries(entries, 'exportar', ['e'])[0]!.entry.id).toBe('e')
  })
})
