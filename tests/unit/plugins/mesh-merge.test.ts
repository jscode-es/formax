import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createPrimitive } from '@/geometry/primitives'
import { mergePluginMesh, meshForPlugin } from '@/plugins/mesh-merge'
import { validMesh, type PluginMesh } from '@/plugins/protocol'

const cube = () => createPrimitive('cube')

describe('plugin meshes keep what plugins leave untouched', () => {
  it('keeps UVs and colours when only positions move', () => {
    const original = { ...cube(), colors: new Float32Array(cube().positions.length).fill(0.5) }
    const moved = Float32Array.from(original.positions, (v) => v * 2)
    const merged = mergePluginMesh(original, { positions: moved, indices: original.indices })
    expect(merged.uvs).toBe(original.uvs)
    expect(merged.colors).toBe(original.colors)
    expect(merged.normals).toHaveLength(moved.length)
  })

  it('drops per-vertex attributes when the vertex count changes, unless the plugin gives them', () => {
    const original = cube()
    const tri: PluginMesh = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]) }
    expect(mergePluginMesh(original, tri).uvs).toBeUndefined()
    const uvs = new Float32Array(6)
    expect(mergePluginMesh(original, { ...tri, uvs }).uvs).toBe(uvs)
  })

  it('validates optional attributes', () => {
    const m = meshForPlugin(cube())
    expect(validMesh(m)?.uvs).toBe(m.uvs)
    expect(validMesh({ ...m, uvs: new Float32Array(3) })).toBeNull()
    expect(validMesh({ ...m, normals: new Float32Array(m.positions.length).fill(Number.NaN) })).toBeNull()
  })
})

describe('built-in plugin formax.shading', () => {
  async function run(command: 'smooth' | 'flat') {
    const handlers = new Map<string, () => Promise<void>>()
    const original = meshForPlugin(cube())
    let out: PluginMesh | null = null
    const formax = {
      commands: { register: (id: string, fn: () => Promise<void>) => handlers.set(id, fn) },
      scene: {
        selection: async () => ['n1'],
        getMesh: async () => original,
        replaceMesh: async (_id: string, mesh: PluginMesh) => ((out = mesh), true),
      },
      ui: { toast: async () => {} },
    }
    new Function('formax', readFileSync('resources/plugins/formax.shading/main.js', 'utf8'))(formax)
    await handlers.get(command)!()
    return { original, out: validMesh(out)! }
  }

  it('smooth: same vertices, shared normals, UVs kept', async () => {
    const { original, out } = await run('smooth')
    expect(out.positions.length).toBe(original.positions.length)
    expect(out.uvs).toEqual(original.uvs)
    expect(out.normals).toHaveLength(original.positions.length)
  })

  it('flat: three vertices per triangle with UVs carried along', async () => {
    const { original, out } = await run('flat')
    expect(out.positions.length).toBe(original.indices.length * 3)
    expect(out.uvs).toHaveLength(original.indices.length * 2)
  })
})
