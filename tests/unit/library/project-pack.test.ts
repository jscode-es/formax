import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/notify/toast', () => ({ toast: { info: () => undefined, success: () => undefined, error: () => undefined } }))
import { createZip, readZip } from '@/io/zip/store-zip'
import { buildPack, readPack } from '@/lib/project/project-pack'
import { createProject } from '@/core/project/factory'
import { readProjectId, serializeProject } from '@/core/project/serialization'

describe('project packs (project + library, ADR 0037)', () => {
  it('readZip reads what createZip writes, and rejects corrupt data', () => {
    const entries = [
      { name: 'a.txt', data: new TextEncoder().encode('hola') },
      { name: 'carpeta/ñ.bin', data: new Uint8Array([0, 1, 2, 255]) },
    ]
    const zip = createZip(entries)
    expect(readZip(zip)).toEqual(entries)
    const broken = zip.slice()
    broken[30 + 5] ^= 0xff // a byte of the first file's data
    expect(() => readZip(broken)).toThrow(/Corrupt/)
    expect(() => readZip(new Uint8Array(40))).toThrow(/Not a ZIP/)
  })

  it('a pack carries the project and the library files that exist', () => {
    const project = serializeProject(createProject('Cofre'))
    const index = {
      version: 1 as const,
      collections: [{ id: 'c1', name: 'Props', parentId: null, color: '#fff', createdAt: 'x' }],
      assets: [
        { id: 'box', name: 'Caja', origin: 'ai' as const, format: 'glb', vertices: 1, triangles: 1, textures: 0, rigged: false, animated: false, createdAt: 'x', collectionId: 'c1' },
        { id: 'gone', name: 'Sin archivo', origin: 'ai' as const, format: 'glb', vertices: 1, triangles: 1, textures: 0, rigged: false, animated: false, createdAt: 'x', collectionId: null },
      ],
    }
    const pack = readPack(buildPack(project, index, { box: new Uint8Array([9, 9]) }))
    expect(pack.project).toEqual(project)
    expect(pack.index.assets.map((a) => a.id)).toEqual(['box'])
    expect(pack.index.collections).toHaveLength(1)
    expect(pack.assets).toEqual({ box: new Uint8Array([9, 9]) })
  })

  it('rejects a ZIP that is not a pack', () => {
    expect(() => readPack(createZip([{ name: 'x', data: new Uint8Array(1) }]))).toThrow(/pack/)
  })

  it('readProjectId reads the id from the header only', () => {
    const p = createProject('X')
    expect(readProjectId(serializeProject(p))).toBe(p.id)
    expect(readProjectId(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})
