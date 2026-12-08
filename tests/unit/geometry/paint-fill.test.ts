import { describe, expect, it } from 'vitest'
import { isGrey, makePattern, makeSeamless, PATTERN_IDS, sampleFill, type FillImage, type PaintFill } from '@/geometry/paint/paint-fill'
import { PaintSession } from '@/geometry/paint/paint-session'

/** Mean difference between two columns (or two rows) of an image. */
function lineDiff(img: FillImage, a: number, b: number, rows: boolean): number {
  const { width: W, height: H, data } = img
  const n = rows ? W : H
  let d = 0
  for (let k = 0; k < n; k++) d += rows ? Math.abs(data[(a * W + k) * 4]! - data[(b * W + k) * 4]!) : Math.abs(data[(k * W + a) * 4]! - data[(k * W + b) * 4]!)
  return d / n
}

/** Across the wrap (last → first column and row) compared with the worst neighbouring pair inside. */
function seamVsInside(img: FillImage): { seam: number; worst: number } {
  const { width: W, height: H } = img
  let worst = 0
  for (let x = 0; x < W - 1; x++) worst = Math.max(worst, lineDiff(img, x, x + 1, false))
  for (let y = 0; y < H - 1; y++) worst = Math.max(worst, lineDiff(img, y, y + 1, true))
  return { seam: Math.max(lineDiff(img, W - 1, 0, false), lineDiff(img, H - 1, 0, true)), worst }
}

const seam = (img: FillImage) => seamVsInside(img).seam

/** A quad (two triangles) on z = 0 from −1 to 1, its UVs covering the square. */
const quad = () => ({
  positions: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
  uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
})

describe('painting with textures', () => {
  it('generates every built-in pattern grey and tileable', () => {
    for (const id of PATTERN_IDS) {
      const img = makePattern(id, 128)
      expect(img.data.length).toBe(128 * 128 * 4)
      expect(isGrey(img)).toBe(true)
      // Across the wrap the image changes no more than between any two neighbouring lines inside.
      const { seam: across, worst } = seamVsInside(img)
      expect(across, id).toBeLessThanOrEqual(worst + 2)
    }
  })

  it('makes any image tileable', () => {
    // A left-to-right ramp has the biggest possible seam.
    const W = 64, H = 64
    const data = new Uint8ClampedArray(W * H * 4)
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([x * 4, x * 4, x * 4, 255], (y * W + x) * 4)
    const ramp = { width: W, height: H, data }
    expect(seam(ramp)).toBeGreaterThan(100)
    expect(seam(makeSeamless(ramp))).toBeLessThan(10)
  })

  it('tints grey patterns between the two colours and keeps colour images as they are', () => {
    const white: FillImage = { width: 1, height: 1, data: new Uint8ClampedArray([255, 255, 255, 255]) }
    const out = [0, 0, 0, 0]
    const fill: PaintFill = { kind: 'pattern', image: white, projection: 'uv', scale: 1, rotation: 0, tint: [[0, 0, 0], [200, 100, 50]] }
    sampleFill(fill, [0, 0, 0], [0, 0, 1], [0.5, 0.5], out)
    expect(out.map(Math.round)).toEqual([200, 100, 50, 255])
    sampleFill({ ...fill, tint: null }, [0, 0, 0], [0, 0, 1], [0.5, 0.5], out)
    expect(out.map(Math.round)).toEqual([255, 255, 255, 255])
  })

  it('repeats triplanar patterns with the object position (one tile per `scale` units)', () => {
    const img = makePattern('checker', 64)
    const fill: PaintFill = { kind: 'pattern', image: img, projection: 'triplanar', scale: 2, rotation: 0 }
    const a = [0, 0, 0, 0], b = [0, 0, 0, 0]
    sampleFill(fill, [0.3, 0.7, 0], [0, 0, 1], [0, 0], a)
    sampleFill(fill, [2.3, 2.7, 0], [0, 0, 1], [0, 0], b) // one tile further on both axes
    expect(b.map(Math.round)).toEqual(a.map(Math.round))
  })

  it('stamps an image only inside its square', () => {
    const img: FillImage = { width: 1, height: 1, data: new Uint8ClampedArray([10, 20, 30, 255]) }
    const fill: PaintFill = { kind: 'stamp', image: img, center: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], half: 0.5 }
    const out = [0, 0, 0, 0]
    sampleFill(fill, [0.2, -0.3, 0], [0, 0, 1], [0, 0], out)
    expect(out.map(Math.round)).toEqual([10, 20, 30, 255])
    sampleFill(fill, [0.7, 0, 0], [0, 0, 1], [0, 0], out)
    expect(out[3]).toBe(0)
  })

  it('paints the pattern into the texture with a dab and with the fill tool', () => {
    const size = 32
    const s = new PaintSession(quad(), size, size, new Uint8ClampedArray(size * size * 4).fill(255))
    const img = makePattern('checker', 64)
    const fill: PaintFill = { kind: 'pattern', image: img, projection: 'uv', scale: 2, rotation: 0, tint: [[0, 0, 0], [255, 0, 0]] }
    s.dab({ center: [0, 0, 0], radius: 3, color: [0, 255, 0], opacity: 1, hardness: 1, fill })
    s.endStroke()
    // Never the flat colour: red and black squares instead of green.
    const values = new Set<string>()
    for (let i = 0; i < size * size; i++) {
      expect(s.data[i * 4 + 1]).toBeLessThan(40)
      values.add(s.data[i * 4]! > 128 ? 'red' : 'dark')
    }
    expect(values).toEqual(new Set(['red', 'dark']))
    const t = new PaintSession(quad(), size, size, new Uint8ClampedArray(size * size * 4).fill(255))
    expect(t.fill([0, 255, 0], 1, fill)).not.toBeNull()
    expect(Array.from(t.data)).toEqual(Array.from(s.data))
  })
})
