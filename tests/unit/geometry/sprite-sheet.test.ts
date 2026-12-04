import { describe, expect, it } from 'vitest'
import { frameNames, opaqueBounds, packSpriteSheet, sheetJson } from '@/geometry/raster/sprite-sheet'

/** w×h frame with one opaque pixel block [x, y, bw, bh] of colour v. */
function frame(name: string, w: number, h: number, block: [number, number, number, number] | null, v = 200) {
  const data = new Uint8ClampedArray(w * h * 4)
  if (block) {
    const [bx, by, bw, bh] = block
    for (let y = by; y < by + bh; y++) for (let x = bx; x < bx + bw; x++) data.set([v, v, v, 255], (y * w + x) * 4)
  }
  return { name, width: w, height: h, data }
}

describe('sprite sheets', () => {
  it('packs frames on a grid with padding and copies their pixels', () => {
    const frames = [frame('a', 4, 4, [0, 0, 4, 4], 10), frame('b', 4, 4, [0, 0, 4, 4], 20), frame('c', 4, 4, [0, 0, 4, 4], 30)]
    const s = packSpriteSheet(frames, { padding: 1 })
    expect(s.columns).toBe(2)
    expect(s.rows).toBe(2)
    expect(s.width).toBe(1 + 2 * 5)
    expect(s.height).toBe(1 + 2 * 5)
    const at = (x: number, y: number) => s.data[(y * s.width + x) * 4]
    expect(at(1, 1)).toBe(10)
    expect(at(6, 1)).toBe(20)
    expect(at(1, 6)).toBe(30)
    expect(at(0, 0)).toBe(0) // padding stays transparent
    expect([s.frames[2]!.x, s.frames[2]!.w, s.frames[2]!.h]).toEqual([1, 4, 4])
    expect(s.frames[2]!.y).toBe(6)
  })

  it('trims transparent borders and keeps the original size and offset', () => {
    const s = packSpriteSheet([frame('walk', 10, 8, [3, 2, 4, 5]), frame('empty', 10, 8, null)], { trim: true, padding: 0, columns: 2 })
    expect(s.frames[0]).toBeDefined()
    const f = s.frames[0]!
    expect([f.w, f.h, f.offsetX, f.offsetY, f.sourceW, f.sourceH, f.trimmed]).toEqual([4, 5, 3, 2, 10, 8, true])
    expect(s.cellW).toBe(4)
    expect(s.frames[1]!.w).toBe(1)
    expect(opaqueBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull()
    const json = JSON.parse(sheetJson(s, 'walk.png', 12))
    expect(json.frames.walk.spriteSourceSize).toEqual({ x: 3, y: 2, w: 4, h: 5 })
    expect(json.frames.walk.sourceSize).toEqual({ w: 10, h: 8 })
    expect(json.meta.image).toBe('walk.png')
    expect(json.meta.frameRate).toBe(12)
    expect(json.animations.all).toEqual(['walk', 'empty'])
  })

  it('rounds to powers of two and names frames uniquely', () => {
    const s = packSpriteSheet([frame('a', 30, 20, null)], { powerOfTwo: true, padding: 2 })
    expect([s.width, s.height]).toEqual([64, 32])
    expect(frameNames(['Run', 'Run', '', 'Run'])).toEqual(['Run', 'Run 2', 'frame', 'Run 3'])
  })
})
