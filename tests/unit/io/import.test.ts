import { describe, expect, it } from 'vitest'
import { importContent } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { ImportError, importModel } from '@/io/importers/import-model'

const enc = (s: string) => new TextEncoder().encode(s)

const OBJ = `
o Tri
v 0 0 0
v 1 0 0
v 0 1 0
f 1 2 3
o Quad
v 0 0 1
v 1 0 1
v 1 1 1
v 0 1 1
f 4 5 6 7
`

const STL = `solid t
facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 1 0 0
  vertex 0 1 0
 endloop
endfacet
endsolid t`

describe('importModel', () => {
  it('imports OBJ objects as meshes under a group', async () => {
    const content = await importModel(enc(OBJ), 'shapes.obj')
    const meshes = content.nodes.filter((n) => n.kind === 'mesh')
    expect(meshes.map((m) => m.name).sort()).toEqual(['Quad', 'Tri'])
    expect(content.rootIds).toHaveLength(1)
    expect(content.nodes.find((n) => n.id === content.rootIds[0])?.name).toBe('shapes')
  })

  it('imports a single-mesh STL directly (no wrapper group)', async () => {
    const content = await importModel(enc(STL), 'part.stl')
    expect(content.nodes).toHaveLength(1)
    expect(content.nodes[0]!.kind).toBe('mesh')
    expect(content.nodes[0]!.name).toBe('part')
    const mesh = Object.values(content.meshes)[0]!
    expect(mesh.positions.length).toBe(9)
    expect(mesh.indices.length).toBe(3)
  })

  it('adds everything in one undoable command', async () => {
    const content = await importModel(enc(OBJ), 'shapes.obj')
    const scene = importContent(content, 'shapes.obj').apply(createProject().scene)
    expect(Object.keys(scene.nodes)).toHaveLength(3)
    expect(scene.rootIds).toHaveLength(1)
    expect(Object.keys(scene.meshes)).toHaveLength(2)
  })

  it('splits a multi-material mesh into one object per material', async () => {
    const obj = `o Box\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nusemtl Wood\nf 1 2 3\nusemtl Metal\nf 1 3 4\n`
    const content = await importModel(enc(obj), 'box.obj')
    const meshes = content.nodes.filter((n) => n.kind === 'mesh')
    expect(meshes).toHaveLength(2)
    expect(content.materials.map((m) => m.name).sort()).toEqual(['Metal', 'Wood'])
    for (const m of meshes) expect(content.meshes[(m as { meshId: string }).meshId]!.indices.length).toBe(3)
  })

  it('rejects unknown formats', async () => {
    await expect(importModel(enc('x'), 'file.xyz')).rejects.toBeInstanceOf(ImportError)
  })
})

describe('subMesh', () => {
  it('keeps only the vertices a material group uses', async () => {
    const { subMesh } = await import('@/io/importers/import-model')
    const data = { positions: new Float32Array(12), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) }
    const part = subMesh(data, 3, 3)!
    expect(Array.from(part.indices)).toEqual([0, 1, 2])
    expect(part.positions.length).toBe(9)
  })
})

describe('glTF lights and cameras', () => {
  it('imports punctual lights and perspective cameras', async () => {
    const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
    const gltf = {
      asset: { version: '2.0' },
      extensionsUsed: ['KHR_lights_punctual'],
      extensions: { KHR_lights_punctual: { lights: [{ type: 'point', color: [1, 0.5, 0], intensity: 12 }] } },
      buffers: [{ byteLength: 36 }],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      cameras: [{ type: 'perspective', perspective: { yfov: Math.PI / 4, znear: 0.1 } }],
      nodes: [{ mesh: 0, name: 'Tri' }, { name: 'Lamp', extensions: { KHR_lights_punctual: { light: 0 } }, translation: [0, 2, 0] }, { name: 'Cam', camera: 0, translation: [0, 1, 5] }],
      scenes: [{ nodes: [0, 1, 2] }],
      scene: 0,
    }
    // GLB: JSON chunk + binary chunk (no external or data URIs, which Node cannot fetch here).
    const json = enc(JSON.stringify(gltf))
    const jsonLen = Math.ceil(json.length / 4) * 4
    const glb = new Uint8Array(12 + 8 + jsonLen + 8 + 36)
    const dv = new DataView(glb.buffer)
    dv.setUint32(0, 0x46546c67, true)
    dv.setUint32(4, 2, true)
    dv.setUint32(8, glb.length, true)
    dv.setUint32(12, jsonLen, true)
    dv.setUint32(16, 0x4e4f534a, true)
    glb.fill(0x20, 20, 20 + jsonLen)
    glb.set(json, 20)
    dv.setUint32(20 + jsonLen, 36, true)
    dv.setUint32(24 + jsonLen, 0x004e4942, true)
    glb.set(new Uint8Array(pos.buffer), 28 + jsonLen)
    const content = await importModel(glb, 'scene.glb')
    const light = content.nodes.find((n) => n.kind === 'light') as { color: string; intensity: number; lightType: string } | undefined
    const camera = content.nodes.find((n) => n.kind === 'camera') as { fov: number } | undefined
    expect(light?.lightType).toBe('point')
    expect(light?.intensity).toBeCloseTo(12)
    expect(light?.color).toBe('#ffbc00')
    expect(camera?.fov).toBeCloseTo(45)
  })
})
