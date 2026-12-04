import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { addPrimitive, setEnvironmentMap } from '@/core/commands/scene-commands'
import { createProject, createTexture } from '@/core/project/factory'
import { parseProject, serializeProject } from '@/core/project/serialization'
import { decodeEnvironment } from '@/engine/viewport/environment-map'

/** A 4×2 Radiance .hdr with flat (uncompressed) RGBE scanlines. */
function tinyHdr(): Uint8Array {
  const header = new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n')
  const pixels = new Uint8Array(4 * 2 * 4)
  for (let i = 0; i < 8; i++) pixels.set([128, 64, 32, 129], i * 4) // ≈ (1, 0.5, 0.25)
  const out = new Uint8Array(header.length + pixels.length)
  out.set(header)
  out.set(pixels, header.length)
  return out
}

describe('environment map', () => {
  it('is stored in the document, kept by gc, saved with the project and removable', () => {
    let scene = addPrimitive('cube', 'Cubo').apply(createProject().scene)
    const tex = createTexture('studio.hdr', 'image/vnd.radiance', tinyHdr())
    scene = setEnvironmentMap(tex).apply(scene)
    expect(scene.environmentMap).toBe(tex.id)
    expect(scene.textures[tex.id]).toBeDefined()
    const back = parseProject(serializeProject({ ...createProject(), scene }))
    expect(back.scene.environmentMap).toBe(tex.id)
    expect(Array.from(back.scene.textures[tex.id]!.data)).toEqual(Array.from(tex.data))
    scene = setEnvironmentMap(null).apply(scene)
    expect(scene.environmentMap).toBeUndefined()
    expect(scene.textures[tex.id]).toBeUndefined()
  })

  it('decodes a Radiance .hdr as a high dynamic range equirectangular texture', async () => {
    const t = await decodeEnvironment(createTexture('sky.hdr', 'image/vnd.radiance', tinyHdr()))
    expect(t.mapping).toBe(THREE.EquirectangularReflectionMapping)
    expect(t.type).toBe(THREE.HalfFloatType)
    expect((t.image as { width: number }).width).toBe(4)
    expect((t.image as { height: number }).height).toBe(2)
    const red = THREE.DataUtils.fromHalfFloat((t.image as { data: Uint16Array }).data[0]!)
    expect(red).toBeCloseTo(1, 1)
  })
})
