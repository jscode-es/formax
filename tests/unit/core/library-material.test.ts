import { describe, expect, it } from 'vitest'
import { addPrimitive, applyLibraryMaterial, cloneMaterialWithTextures } from '@/core/commands/scene-commands'
import { createMaterial, createProject } from '@/core/project/factory'
import type { TextureAsset } from '@/core/project/types'
import { filterAssets } from '@/stores/library-store'
import type { LibraryAsset } from '@/library/types'

const tex = (id: string): TextureAsset => ({ id, name: id, mime: 'image/png', data: new Uint8Array([1, 2, 3]) })

describe('library materials', () => {
  it('clones a material with new ids for it and every texture it uses', () => {
    const material = { ...createMaterial({ name: 'Bronce' }), maps: { albedo: 't1', normal: 't2' }, paintLayers: { albedo: { base: 't3', layers: [{ id: 'l', name: 'L', texture: 't4', opacity: 1, visible: true, blend: 'normal' as const }] } } }
    const textures = { t1: tex('t1'), t2: tex('t2'), t3: tex('t3'), t4: tex('t4'), other: tex('other') }
    const copy = cloneMaterialWithTextures(material as never, textures)
    expect(copy.material.id).not.toBe(material.id)
    expect(copy.textures).toHaveLength(4) // not the unused one
    const ids = new Set(copy.textures.map((t) => t.id))
    expect(ids.has(copy.material.maps.albedo!)).toBe(true)
    expect(ids.has(copy.material.maps.normal!)).toBe(true)
    expect(ids.has(copy.material.paintLayers!.albedo!.base)).toBe(true)
    expect(ids.has(copy.material.paintLayers!.albedo!.layers[0]!.texture)).toBe(true)
    expect([...ids].some((id) => id in textures)).toBe(false)
  })

  it('applies a library material to meshes and keeps its textures', () => {
    const add = addPrimitive('cube', 'Cubo')
    const scene = add.apply(createProject().scene)
    const cube = add.selectAfter![0]!
    const material = { ...createMaterial({ name: 'Oro' }), maps: { albedo: 'a' } }
    const next = applyLibraryMaterial(material, { a: tex('a') }, [cube]).apply(scene)
    const applied = next.materials[(next.nodes[cube] as { materialId: string }).materialId]!
    expect(applied.name).toBe('Oro')
    expect(next.textures[applied.maps.albedo!]?.data).toEqual(new Uint8Array([1, 2, 3]))
    expect(Object.keys(next.materials)).toHaveLength(1) // the cube's old material is gone
  })

  it('filters the library to materials', () => {
    const base = { origin: 'modeled', format: 'formax', vertices: 0, triangles: 0, textures: 0, rigged: false, animated: false, createdAt: '2026-01-01', collectionId: null } as const
    const assets: LibraryAsset[] = [
      { ...base, id: '1', name: 'Silla' },
      { ...base, id: '2', name: 'Bronce', kind: 'material' },
    ]
    expect(filterAssets(assets, '', 'material', 'name').map((a) => a.name)).toEqual(['Bronce'])
    expect(filterAssets(assets, '', 'all', 'name')).toHaveLength(2)
  })
})
