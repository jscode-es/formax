import { describe, expect, it } from 'vitest'
import { BUILTIN_BRUSHES } from '@/geometry/paint/brush-presets'
import { builtinTip, makeTip, sampleTip, TIP_IDS, tipFromBytes, tipFromImage, tipToBytes } from '@/geometry/paint/brush-tips'
import { PaintSession } from '@/geometry/paint/paint-session'

describe('brush tips', () => {
  it('generates every built-in tip in 0..1 with something to paint, the same on every run', () => {
    for (const id of TIP_IDS) {
      const tip = makeTip(id)
      expect(tip.data.length).toBe(tip.size * tip.size)
      let max = 0
      for (const v of tip.data) {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(1)
        max = Math.max(max, v)
      }
      expect(max, id).toBeGreaterThan(0.4)
      expect(Array.from(makeTip(id).data.slice(0, 500))).toEqual(Array.from(tip.data.slice(0, 500)))
    }
  })

  it('every preset points to a tip that exists', () => {
    for (const b of BUILTIN_BRUSHES) if (b.tip) expect(builtinTip(b.tip), b.id).not.toBeNull()
  })

  it('samples bilinearly with v up and 0 outside', () => {
    const tip = { size: 2, data: Float32Array.from([1, 0, 0, 0]) } // top-left texel
    expect(sampleTip(tip, 0.25, 0.75)).toBeCloseTo(1)
    expect(sampleTip(tip, 0.75, 0.25)).toBeCloseTo(0)
    expect(sampleTip(tip, 1.5, 0.5)).toBe(0)
  })

  it('reads an image: alpha when it has transparency, darkness when opaque', () => {
    const opaque = Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 255]) // black, white
    const t1 = tipFromImage(opaque, 2, 1, 2)
    expect(t1.data[0]).toBeCloseTo(1) // black → paint
    expect(t1.data[1]).toBeCloseTo(0)
    expect(t1.data[2]).toBe(0) // outside the image (it is wider than tall)
    const alpha = Uint8ClampedArray.from([255, 255, 255, 0, 255, 255, 255, 255])
    const t2 = tipFromImage(alpha, 2, 1, 2)
    expect(t2.data[0]).toBeCloseTo(0)
    expect(t2.data[1]).toBeCloseTo(1)
    const back = tipFromBytes(tipToBytes(t1), 2)
    expect(back.data[0]).toBeCloseTo(1)
  })
})

describe('painting with a tip', () => {
  const quad = () =>
    new PaintSession(
      { positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) },
      64,
      64,
      new Uint8ClampedArray(64 * 64 * 4),
    )
  const px = (s: PaintSession, x: number, y: number) => s.data[(y * 64 + x) * 4]!
  const frame = { u: [1, 0, 0] as [number, number, number], v: [0, 1, 0] as [number, number, number] }

  it('stamps the tip shape: a square tip reaches the corners a round dab misses', () => {
    const square = { size: 4, data: new Float32Array(16).fill(1) }
    const s = quad()
    s.dab({ center: [0.5, 0.5, 0], radius: 0.2, color: [255, 0, 0], opacity: 1, hardness: 1, tip: square, frame })
    expect(px(s, 32 + 11, 32 + 11)).toBe(255) // inside the square, outside the circle
    const round = quad()
    round.dab({ center: [0.5, 0.5, 0], radius: 0.2, color: [255, 0, 0], opacity: 1, hardness: 1 })
    expect(px(round, 32 + 11, 32 + 11)).toBe(0)
  })

  it('leaves the empty parts of the tip unpainted and follows the frame orientation', () => {
    // Paint only in the top half of the tip.
    const top = { size: 2, data: Float32Array.from([1, 1, 0, 0]) }
    const up = quad()
    up.dab({ center: [0.5, 0.5, 0], radius: 0.2, color: [255, 0, 0], opacity: 1, hardness: 1, tip: top, frame })
    expect(px(up, 32, 32 + 8)).toBe(255) // +y side (row = v)
    expect(px(up, 32, 32 - 8)).toBe(0)
    // Turned upside down by the frame.
    const down = quad()
    down.dab({ center: [0.5, 0.5, 0], radius: 0.2, color: [255, 0, 0], opacity: 1, hardness: 1, tip: top, frame: { u: [-1, 0, 0], v: [0, -1, 0] } })
    expect(px(down, 32, 32 - 8)).toBe(255)
    expect(px(down, 32, 32 + 8)).toBe(0)
  })
})
