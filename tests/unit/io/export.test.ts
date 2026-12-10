import { describe, expect, it } from 'vitest'
import { addPrimitive } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { ExportError, exportModel } from '@/io/exporters/export-model'
import { importModel } from '@/io/importers/import-model'
import { setKey } from '@/core/animation/animation'
import { newClip } from '@/core/animation/clips'

const sceneWith = (...kinds: Parameters<typeof addPrimitive>[0][]) =>
  kinds.reduce((s, k) => addPrimitive(k, k).apply(s), createProject().scene)

/** three's glTF exporter reads its buffers with FileReader, which Node does not have. */
function ensureFileReader(): void {
  if (typeof (globalThis as { FileReader?: unknown }).FileReader === 'undefined') {
    class NodeFileReader {
      result: string | ArrayBuffer | null = null
      onloadend: (() => void) | null = null
      onload: (() => void) | null = null
      readAsArrayBuffer(blob: Blob) {
        void blob.arrayBuffer().then((b) => this.done(b))
      }
      readAsDataURL(blob: Blob) {
        void blob.arrayBuffer().then((b) => this.done(`data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(b).toString('base64')}`))
      }
      private done(result: string | ArrayBuffer) {
        this.result = result
        this.onload?.()
        this.onloadend?.()
      }
    }
    ;(globalThis as { FileReader?: unknown }).FileReader = NodeFileReader
  }
}

describe('exportModel', () => {
  it('exports OBJ text', async () => {
    const text = new TextDecoder().decode(await exportModel(sceneWith('cube'), { format: 'obj', upAxis: 'y', scale: 1 }))
    expect(text.match(/^v /gm)).toHaveLength(24)
    expect(text).toContain('f ')
  })

  it('writes one glTF animation per clip, named after it', async () => {
    ensureFileReader()
    const add = addPrimitive('cube', 'cube')
    const base = add.apply(createProject().scene)
    const id = add.selectAfter![0]!
    const k = (frame: number, x: number) => ({ frame, value: [x, 0, 0] as [number, number, number], interp: 'linear' as const, easing: 'auto' as const })
    let anim = setKey(setKey({ tracks: {}, clipName: 'Andar' }, id, 'position', k(0, 0)), id, 'position', k(10, 1))
    anim = newClip(anim, 'c2', 'Saltar', 'Andar')
    anim = setKey(setKey(anim, id, 'position', k(0, 0)), id, 'position', k(5, 2))
    const bytes = await exportModel({ ...base, animation: anim }, { format: 'gltf', upAxis: 'y', scale: 1, animation: { fps: 24, start: 0 } })
    const gltf = JSON.parse(new TextDecoder().decode(bytes)) as { animations?: { name: string }[] }
    expect(gltf.animations?.map((a) => a.name).sort()).toEqual(['Andar', 'Saltar'])
  })

  it('keeps editor-only material objects out of glTF extras (B19.0.1)', async () => {
    ensureFileReader()
    const bytes = await exportModel(sceneWith('cube', 'sphere'), { format: 'gltf', upAxis: 'y', scale: 1 })
    const text = new TextDecoder().decode(bytes)
    expect(text).not.toContain('formaxOriginalMaterial')
    const gltf = JSON.parse(text) as { nodes: { extras?: Record<string, unknown> }[] }
    for (const node of gltf.nodes) for (const value of Object.values(node.extras ?? {})) expect(typeof value).not.toBe('object')
  })

  it('exports binary STL sized by triangle count', async () => {
    const bytes = await exportModel(sceneWith('cube'), { format: 'stl', upAxis: 'y', scale: 1 })
    expect(bytes.byteLength).toBe(84 + 50 * 12)
  })

  it('applies scale and Z-up (round trip through OBJ)', async () => {
    // A cube sits on the grid (y from 0 to 1). With Z-up ×1000 it spans z 0..1000.
    const bytes = await exportModel(sceneWith('cube'), { format: 'obj', upAxis: 'z', scale: 1000 })
    const content = await importModel(bytes, 'out.obj')
    const pos = Object.values(content.meshes)[0]!.positions
    let minZ = Infinity, maxZ = -Infinity
    for (let i = 2; i < pos.length; i += 3) {
      minZ = Math.min(minZ, pos[i]!)
      maxZ = Math.max(maxZ, pos[i]!)
    }
    expect(minZ).toBeCloseTo(0, 3)
    expect(maxZ).toBeCloseTo(1000, 3)
  })

  it('exports only the selection when nodeIds is given', async () => {
    const add = addPrimitive('sphere', 'S')
    const scene = add.apply(sceneWith('cube'))
    const text = new TextDecoder().decode(await exportModel(scene, { format: 'obj', upAxis: 'y', scale: 1, nodeIds: add.selectAfter }))
    expect(text).not.toContain('o cube')
    expect(text.match(/^v /gm)!.length).toBeGreaterThan(24)
  })

  it('exports USDZ (a zip whose first file is the USD scene)', async () => {
    const bytes = await exportModel(sceneWith('cube'), { format: 'usd', upAxis: 'y', scale: 1 })
    // Local file header "PK\x03\x04", then the name of the first entry.
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04])
    const name = new TextDecoder().decode(bytes.slice(30, 30 + bytes[26]!))
    expect(name).toMatch(/\.usda$/)
  })

  it('exports FBX as ASCII 7.4', async () => {
    const bytes = await exportModel(sceneWith('cube'), { format: 'fbx', upAxis: 'y', scale: 1 })
    const text = new TextDecoder().decode(bytes)
    expect(text.startsWith('; FBX 7.4.0 project file')).toBe(true)
    expect(text).toContain('Geometry::')
  })

  it('reports unsupported formats', async () => {
    await expect(exportModel(sceneWith('cube'), { format: 'dwg' as never, upAxis: 'y', scale: 1 })).rejects.toBeInstanceOf(ExportError)
  })
})

describe('vertex colours', () => {
  // GLB writes them as COLOR_0 too (three's exporter), but needs FileReader (not in Node tests).
  it('round-trip through OBJ', async () => {
    const add = addPrimitive('cube', 'cube')
    let scene = add.apply(createProject().scene)
    const node = scene.nodes[add.selectAfter![0]!] as { meshId: string }
    const mesh = scene.meshes[node.meshId]!
    const colors = new Float32Array(mesh.positions.length)
    for (let i = 0; i < colors.length; i += 3) colors.set([1, 0.5, 0], i)
    scene = { ...scene, meshes: { ...scene.meshes, [node.meshId]: { ...mesh, colors } } }
    const bytes = await exportModel(scene, { format: 'obj', upAxis: 'y', scale: 1 })
    const content = await importModel(bytes, 'out.obj')
    const back = Object.values(content.meshes)[0]!
    expect(back.colors).toBeDefined()
    expect(back.colors![0]).toBeCloseTo(1, 2)
    expect(back.colors![1]).toBeCloseTo(0.5, 2)
  })
})
