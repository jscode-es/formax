import { describe, expect, it } from 'vitest'
import { animationClipFromFile } from '@/io/importers/anim-clip'

// three's FileLoader (data: URIs) reports progress with ProgressEvent, missing in plain Node.
const g = globalThis as { ProgressEvent?: unknown }
g.ProgressEvent ??= class extends Event {
  constructor(type: string, init: Record<string, unknown> = {}) {
    super(type)
    Object.assign(this, init)
  }
}

/** glTF with a two-bone skin (Hips → Spine) and a 1 s animation turning the spine 90° about Z. */
function gltf(): Uint8Array {
  const times = new Float32Array([0, 1])
  const s = Math.SQRT1_2
  const rots = new Float32Array([0, 0, 0, 1, 0, 0, s, s])
  const moves = new Float32Array([0, 1, 0, 0, 1.5, 0])
  const bin = new Uint8Array(times.byteLength + rots.byteLength + moves.byteLength)
  bin.set(new Uint8Array(times.buffer), 0)
  bin.set(new Uint8Array(rots.buffer), 8)
  bin.set(new Uint8Array(moves.buffer), 40)
  const uri = 'data:application/octet-stream;base64,' + Buffer.from(bin).toString('base64')
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'mixamorig:Hips', translation: [0, 1, 0], children: [1] },
      { name: 'mixamorig:Spine', translation: [0, 0.2, 0] },
    ],
    skins: [{ joints: [0, 1] }],
    buffers: [{ byteLength: bin.byteLength, uri }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 8 },
      { buffer: 0, byteOffset: 8, byteLength: 32 },
      { buffer: 0, byteOffset: 40, byteLength: 24 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 1, componentType: 5126, count: 2, type: 'VEC4' },
      { bufferView: 2, componentType: 5126, count: 2, type: 'VEC3' },
    ],
    animations: [{
      name: 'Bend',
      samplers: [{ input: 0, output: 1, interpolation: 'LINEAR' }, { input: 0, output: 2, interpolation: 'LINEAR' }],
      channels: [{ sampler: 0, target: { node: 1, path: 'rotation' } }, { sampler: 1, target: { node: 0, path: 'translation' } }],
    }],
  }
  return new TextEncoder().encode(JSON.stringify(json))
}

describe('animation from FBX / glTF', () => {
  it('reads the bone tree and samples the first animation per scene frame', async () => {
    const clip = await animationClipFromFile(gltf(), 'walk.gltf', 24)
    // three's loaders sanitise names (the colon goes).
    expect(clip.bones.map((b) => b.name)).toEqual(['mixamorigHips', 'mixamorigSpine'])
    expect(clip.bones[1]!.parent).toBe(0)
    expect(clip.bones[0]!.length).toBeCloseTo(0.2, 5)
    expect(clip.frames).toHaveLength(25)
    expect(clip.seconds).toBeCloseTo(1, 5)
    // Spine ends turned 90° about Z; halfway 45°.
    expect(clip.rotation[1]![24]![2]).toBeCloseTo(Math.PI / 2, 4)
    expect(clip.rotation[1]![12]![2]).toBeCloseTo(Math.PI / 4, 2)
    // Only the top bone travels.
    expect(clip.position[0]![24]![1]).toBeCloseTo(1.5, 4)
    expect(clip.position[1]).toBeNull()
  })
})
