import { describe, expect, it } from 'vitest'
import { DEFAULT_COLLECTIONS, withDefaultCollections } from '@/library/default-collections'
import type { LibraryCollection } from '@/library/types'

const names = { characters: 'Personajes', props: 'Objetos', environments: 'Entornos', vehicles: 'Vehículos', print: 'Impresión 3D' }
let n = 0
const id = () => `c${n++}`

describe('default library collections', () => {
  it('creates the default folders in a new library', () => {
    const out = withDefaultCollections([], false, (k) => names[k], id, 'now')
    expect(out.map((c) => c.name)).toEqual(Object.values(names))
    expect(out.every((c) => c.parentId === null && c.icon)).toBe(true)
    expect(out).toHaveLength(DEFAULT_COLLECTIONS.length)
  })
  it('does nothing once seeded (deleted folders stay deleted)', () => {
    expect(withDefaultCollections([], true, (k) => names[k], id, 'now')).toEqual([])
  })
  it('skips names the user already has', () => {
    const mine: LibraryCollection = { id: 'x', name: 'personajes', parentId: null, color: '#fff', createdAt: 'then' }
    const out = withDefaultCollections([mine], false, (k) => names[k], id, 'now')
    expect(out.filter((c) => c.name.toLowerCase() === 'personajes')).toHaveLength(1)
    expect(out).toHaveLength(DEFAULT_COLLECTIONS.length)
  })
})
