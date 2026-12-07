import { describe, expect, it } from 'vitest'
import { growBorders, PaintSession } from '@/geometry/paint/paint-session'

/** Unit quad in XY (0..1) mapped to the full UV square: texel (x, y) ↔ point (x/W, y/H). */
function quad(size = 64, fill = 0) {
  const mesh = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  }
  const data = new Uint8ClampedArray(size * size * 4).fill(fill)
  return new PaintSession(mesh, size, size, data)
}

const px = (s: PaintSession, x: number, y: number) => Array.from(s.data.subarray((y * s.width + x) * 4, (y * s.width + x) * 4 + 4))

describe('paint session', () => {
  it('paints a round dab where the brush touches the surface', () => {
    const s = quad()
    const rect = s.dab({ center: [0.5, 0.5, 0], radius: 0.1, color: [255, 0, 0], opacity: 1, hardness: 1 })
    expect(rect).not.toBeNull()
    expect(px(s, 32, 32)).toEqual([255, 0, 0, 255])
    expect(px(s, 2, 2)).toEqual([0, 0, 0, 0]) // far away: untouched
    expect(px(s, 32 + 8, 32)[0]).toBe(0) // 8 texels = 0.125 > radius
    expect(s.changed).toBe(true)
  })

  it('scales the dab by a per-vertex mask', () => {
    const s = quad()
    // Only vertex 1 (x = 1, y = 0) is unmasked: paint fades towards it.
    s.dab({ center: [0.5, 0.5, 0], radius: 1, color: [255, 0, 0], opacity: 1, hardness: 1, mask: Float32Array.from([0, 1, 0, 0]) })
    expect(px(s, 60, 2)[0]).toBeGreaterThan(200)
    expect(px(s, 2, 60)[0]).toBe(0)
  })

  it('never builds up past the brush opacity within one stroke', () => {
    const s = quad()
    s.beginStroke()
    for (let i = 0; i < 5; i++) s.dab({ center: [0.5, 0.5, 0], radius: 0.1, color: [200, 200, 200], opacity: 0.5, hardness: 1 })
    s.endStroke()
    expect(px(s, 32, 32)[0]).toBe(100)
    // A second stroke adds on top of the first one.
    s.dab({ center: [0.5, 0.5, 0], radius: 0.1, color: [200, 200, 200], opacity: 0.5, hardness: 1 })
    s.endStroke()
    expect(px(s, 32, 32)[0]).toBe(150)
  })

  it('erases back to the original texture and undoes/redoes strokes', () => {
    const s = quad(64, 10)
    s.dab({ center: [0.5, 0.5, 0], radius: 0.2, color: [250, 250, 250], opacity: 1, hardness: 1 })
    s.endStroke()
    expect(px(s, 32, 32)[0]).toBe(250)
    s.dab({ center: [0.5, 0.5, 0], radius: 0.05, color: [0, 0, 0], opacity: 1, hardness: 1, erase: true })
    s.endStroke()
    expect(px(s, 32, 32)[0]).toBe(10)
    expect(px(s, 32 + 8, 32)[0]).toBe(250)
    expect(s.undo()).not.toBeNull()
    expect(px(s, 32, 32)[0]).toBe(250)
    s.undo()
    expect(px(s, 32, 32)[0]).toBe(10)
    expect(s.canUndo).toBe(false)
    s.redo()
    expect(px(s, 32, 32)[0]).toBe(250)
  })

  it('fills the covered area, samples colors and pads island borders on export', () => {
    // Mesh covering only the left half of the texture.
    const mesh = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
      uvs: new Float32Array([0, 0, 0.5, 0, 0.5, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    }
    const s = new PaintSession(mesh, 32, 32, new Uint8ClampedArray(32 * 32 * 4))
    s.fill([0, 128, 255])
    expect(px(s, 4, 4)).toEqual([0, 128, 255, 255])
    expect(px(s, 28, 4)).toEqual([0, 0, 0, 0])
    expect(s.sampleUv(0.1, 0.5)).toEqual([0, 128, 255])
    const out = s.exportRgba(2)
    expect(out[(4 * 32 + 17) * 4 + 1]).toBe(128) // grown just past the border
    expect(out[(4 * 32 + 28) * 4 + 1]).toBe(0) // far texels stay as they were
    s.undo()
    expect(px(s, 4, 4)).toEqual([0, 0, 0, 0])
  })

  it('grows borders only a few texels', () => {
    const rgba = new Uint8ClampedArray(8 * 1 * 4)
    const mask = new Uint8Array(8)
    rgba.set([90, 90, 90, 255], 0)
    mask[0] = 1
    growBorders(rgba, mask, 8, 1, 2)
    expect(rgba[4]).toBe(90)
    expect(rgba[8]).toBe(90)
    expect(rgba[12]).toBe(0)
  })
})

describe('paint session raycast', () => {
  it('hits the surface and reports the UV there', () => {
    const s = quad()
    const hit = s.raycast([0.25, 0.75, 5], [0, 0, -1])!
    expect(hit.point[0]).toBeCloseTo(0.25)
    expect(hit.uv[0]).toBeCloseTo(0.25)
    expect(hit.uv[1]).toBeCloseTo(0.75)
    expect(Math.abs(hit.normal[2])).toBeCloseTo(1)
    expect(s.raycast([3, 3, 5], [0, 0, -1])).toBeNull()
  })
})
