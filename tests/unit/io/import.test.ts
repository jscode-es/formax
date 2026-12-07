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

/** GLB with a JSON chunk and one binary chunk. */
function glb(gltf: object, bin: Uint8Array): Uint8Array {
  const json = enc(JSON.stringify(gltf))
  const jsonLen = Math.ceil(json.length / 4) * 4
  const binLen = Math.ceil(bin.length / 4) * 4
  const out = new Uint8Array(12 + 8 + jsonLen + 8 + binLen)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, 0x46546c67, true)
  dv.setUint32(4, 2, true)
  dv.setUint32(8, out.length, true)
  dv.setUint32(12, jsonLen, true)
  dv.setUint32(16, 0x4e4f534a, true)
  out.fill(0x20, 20, 20 + jsonLen)
  out.set(json, 20)
  dv.setUint32(20 + jsonLen, binLen, true)
  dv.setUint32(24 + jsonLen, 0x004e4942, true)
  out.set(bin, 28 + jsonLen)
  return out
}

describe('glTF skeletons', () => {
  it('imports bones under an armature and binds the skinned mesh with its weights', async () => {
    const bin = new Uint8Array(224)
    new Float32Array(bin.buffer, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 1, 0])
    bin.set([0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0], 36)
    new Float32Array(bin.buffer, 48, 12).set([1, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0, 0])
    // Inverse bind: root at the origin, child bone at y = 1.
    new Float32Array(bin.buffer, 96, 32).set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1])
    const gltf = {
      asset: { version: '2.0' },
      buffers: [{ byteLength: 224 }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 36 },
        { buffer: 0, byteOffset: 36, byteLength: 12 },
        { buffer: 0, byteOffset: 48, byteLength: 48 },
        { buffer: 0, byteOffset: 96, byteLength: 128 },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
        { bufferView: 1, componentType: 5121, count: 3, type: 'VEC4' },
        { bufferView: 2, componentType: 5126, count: 3, type: 'VEC4' },
        { bufferView: 3, componentType: 5126, count: 2, type: 'MAT4' },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, JOINTS_0: 1, WEIGHTS_0: 2 } }] }],
      skins: [{ joints: [1, 2], inverseBindMatrices: 3 }],
      nodes: [
        { name: 'Body', mesh: 0, skin: 0 },
        { name: 'Root', children: [2] },
        { name: 'Arm', translation: [0, 1, 0] },
      ],
      scenes: [{ nodes: [0, 1] }],
      scene: 0,
    }
    const content = await importModel(glb(gltf, bin), 'rig.glb')
    const armature = content.nodes.find((n) => n.kind === 'armature')
    const bones = content.nodes.filter((n) => n.kind === 'bone')
    expect(armature).toBeDefined()
    expect(bones.map((b) => b.name)).toEqual(['Root', 'Arm'])
    expect(bones[0]!.parentId).toBe(armature!.id)
    expect(bones[1]!.parentId).toBe(bones[0]!.id)
    expect((bones[0] as { length: number }).length).toBeCloseTo(1)
    const mesh = content.nodes.find((n) => n.kind === 'mesh') as { skinId?: string } | undefined
    const skin = mesh?.skinId ? content.skins?.[mesh.skinId] : undefined
    expect(skin?.armatureId).toBe(armature!.id)
    expect(skin?.bones).toEqual(bones.map((b) => b.id))
    expect(Array.from(skin!.joints.slice(8, 12))).toEqual([0, 1, 0, 0])
    expect(Array.from(skin!.weights.slice(8, 10))).toEqual([0.5, 0.5])
    expect(skin!.inverseBind[29]).toBeCloseTo(-1)
    // One command adds the skins with the nodes.
    const scene = importContent(content, "rig.glb").apply(createProject().scene)
    expect(Object.keys(scene.skins ?? {})).toEqual([mesh!.skinId])
  })
})

describe('glTF animations', () => {
  it('samples each animation into keys on the imported nodes, one clip per animation', async () => {
    const bin = new Uint8Array(68)
    new Float32Array(bin.buffer, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 1, 0])
    new Float32Array(bin.buffer, 36, 2).set([0, 1])
    new Float32Array(bin.buffer, 44, 6).set([0, 0, 0, 0, 2, 0])
    const gltf = {
      asset: { version: '2.0' },
      buffers: [{ byteLength: 68 }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 36 },
        { buffer: 0, byteOffset: 36, byteLength: 8 },
        { buffer: 0, byteOffset: 44, byteLength: 24 },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
        { bufferView: 1, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
        { bufferView: 2, componentType: 5126, count: 2, type: 'VEC3' },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      nodes: [{ name: 'Jumper', mesh: 0 }, { name: 'Still', mesh: 0, translation: [3, 0, 0] }],
      animations: [
        { name: 'Jump', channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }], samplers: [{ input: 1, output: 2, interpolation: 'LINEAR' }] },
        { name: 'Jump again', channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }], samplers: [{ input: 1, output: 2, interpolation: 'LINEAR' }] },
      ],
      scenes: [{ nodes: [0, 1] }],
      scene: 0,
    }
    const content = await importModel(glb(gltf, bin), 'jump.glb', { fps: 10, start: 5 })
    const jumper = content.nodes.find((n) => n.name === 'Jumper')!
    const still = content.nodes.find((n) => n.name === 'Still')!
    expect(content.animation?.clips.map((c) => c.name)).toEqual(['Jump', 'Jump again'])
    expect(content.animation?.lastFrame).toBe(15)
    const keys = content.animation!.clips[0]!.tracks[jumper.id]!.position!
    expect(keys).toHaveLength(11)
    expect(keys[0]!.frame).toBe(5)
    expect(keys[5]!.value[1]).toBeCloseTo(1)
    expect(keys[10]!.value[1]).toBeCloseTo(2)
    expect(content.animation!.clips[0]!.tracks[still.id]).toBeUndefined()
    // The rest pose stays the file's, not the last sampled frame.
    expect(jumper.transform.position[1]).toBeCloseTo(0)
    const scene = importContent(content, 'jump.glb').apply(createProject().scene)
    expect(scene.animation?.clipName).toBe('Jump')
    expect(scene.animation?.tracks[jumper.id]?.position).toHaveLength(11)
    expect(scene.animation?.clips?.map((c) => c.name)).toEqual(['Jump again'])
  })
})
