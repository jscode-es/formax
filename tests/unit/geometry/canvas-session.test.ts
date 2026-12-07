import { describe, expect, it } from 'vitest'
import { CanvasSession, cropRgba, type Layer2D } from '@/geometry/raster/canvas-session'

const layer = (id: string, w: number, h: number, fill?: [number, number, number, number]): Layer2D => {
  const data = new Uint8ClampedArray(w * h * 4)
  if (fill) for (let i = 0; i < w * h; i++) data.set(fill, i * 4)
  return { id, name: id, opacity: 1, visible: true, blend: 'normal', data }
}
const px = (s: CanvasSession, x: number, y: number) => Array.from(s.display.subarray((y * s.width + x) * 4, (y * s.width + x) * 4 + 4))

describe('2D canvas session', () => {
  it('paints round dabs with per-stroke opacity and anti-aliased edges', () => {
    const s = new CanvasSession(32, 32, [layer('a', 32, 32)])
    s.beginStroke()
    for (let i = 0; i < 4; i++) s.dab({ x: 16, y: 16, radius: 5, color: [255, 0, 0], opacity: 0.5, hardness: 1 })
    s.endStroke()
    expect(px(s, 16, 16)).toEqual([255, 0, 0, 128])
    expect(px(s, 0, 0)[3]).toBe(0)
    // Edge pixel is partially covered.
    const edge = px(s, 20, 16)[3]!
    expect(edge).toBeGreaterThan(0)
    expect(edge).toBeLessThanOrEqual(128)
  })

  it('erases, undoes and redoes', () => {
    const s = new CanvasSession(16, 16, [layer('a', 16, 16, [0, 0, 255, 255])])
    s.dab({ x: 8, y: 8, radius: 3, color: [0, 0, 0], opacity: 1, hardness: 1, erase: true })
    s.endStroke()
    expect(px(s, 8, 8)[3]).toBe(0)
    s.undo()
    expect(px(s, 8, 8)).toEqual([0, 0, 255, 255])
    s.redo()
    expect(px(s, 8, 8)[3]).toBe(0)
  })

  it('composites layers with opacity and visibility', () => {
    const base = layer('base', 8, 8, [255, 255, 255, 255])
    const top = layer('top', 8, 8, [0, 0, 0, 255])
    const s = new CanvasSession(8, 8, [base, top])
    expect(px(s, 1, 1)).toEqual([0, 0, 0, 255])
    s.setLayer('top', { opacity: 0.5 })
    expect(px(s, 1, 1)[0]).toBe(128)
    s.setLayer('top', { visible: false })
    expect(px(s, 1, 1)).toEqual([255, 255, 255, 255])
  })

  it('flood fills a region bounded by different colors', () => {
    const l = layer('a', 10, 10, [255, 255, 255, 255])
    // A vertical black wall at x = 5.
    for (let y = 0; y < 10; y++) l.data.set([0, 0, 0, 255], (y * 10 + 5) * 4)
    const s = new CanvasSession(10, 10, [l])
    s.fill(1, 1, [255, 0, 0])
    expect(px(s, 0, 9)).toEqual([255, 0, 0, 255])
    expect(px(s, 5, 5)).toEqual([0, 0, 0, 255])
    expect(px(s, 8, 8)).toEqual([255, 255, 255, 255])
    s.undo()
    expect(px(s, 0, 9)).toEqual([255, 255, 255, 255])
  })

  it('draws shapes and stamps pixels', () => {
    const s = new CanvasSession(20, 20, [layer('a', 20, 20)])
    s.shape('rect', [2, 2], [10, 10], [0, 255, 0], { opacity: 1, width: 1, filled: true })
    expect(px(s, 5, 5)).toEqual([0, 255, 0, 255])
    expect(px(s, 15, 15)[3]).toBe(0)
    s.shape('line', [0, 15], [19, 15], [0, 0, 255], { opacity: 1, width: 2, filled: false })
    expect(px(s, 10, 15)[2]).toBe(255)
    s.stamp(new Uint8ClampedArray([9, 9, 9, 255]), 1, 1, 18, 1)
    expect(px(s, 18, 1)).toEqual([9, 9, 9, 255])
    expect(s.sample(5, 5)).toEqual([0, 255, 0])
  })

  it('adds, moves and removes layers but keeps at least one', () => {
    const s = new CanvasSession(4, 4, [layer('a', 4, 4)])
    s.addLayer('b', 'B')
    expect(s.activeId).toBe('b')
    s.moveLayer('b', -1)
    expect(s.layers.map((l) => l.id)).toEqual(['b', 'a'])
    s.removeLayer('b')
    expect(s.removeLayer('a')).toBeNull()
    expect(s.layers).toHaveLength(1)
  })
})

describe('crop', () => {
  it('cuts a rectangle out of an RGBA image', () => {
    const w = 4, h = 3
    const data = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) data[i * 4] = i
    const out = cropRgba(data, w, { x: 1, y: 1, w: 2, h: 2 })
    expect(Array.from(out.filter((_, i) => i % 4 === 0))).toEqual([5, 6, 9, 10])
  })
})

describe('CanvasSession selection', () => {
  const red: [number, number, number] = [255, 0, 0]
  function painted() {
    const layer = { id: 'l', name: 'L', opacity: 1, visible: true, blend: 'normal' as const, data: new Uint8ClampedArray(8 * 8 * 4) }
    const s = new CanvasSession(8, 8, [layer])
    s.shape('rect', [0, 0], [4, 4], red, { opacity: 1, width: 1, filled: true })
    return { s, layer }
  }
  const alphaAt = (l: { data: Uint8ClampedArray }, x: number, y: number) => l.data[(y * 8 + x) * 4 + 3]!

  it('moves the selected pixels and undoes it in one step', () => {
    const { s, layer } = painted()
    expect(alphaAt(layer, 1, 1)).toBe(255)
    s.moveRegion({ x: 0, y: 0, w: 4, h: 4 }, 4, 4)
    expect(alphaAt(layer, 1, 1)).toBe(0)
    expect(alphaAt(layer, 5, 5)).toBe(255)
    s.undo()
    expect(alphaAt(layer, 1, 1)).toBe(255)
    expect(alphaAt(layer, 5, 5)).toBe(0)
  })

  it('clears the selection on the active layer', () => {
    const { s, layer } = painted()
    s.clearRegion({ x: 0, y: 0, w: 2, h: 2 })
    expect(alphaAt(layer, 1, 1)).toBe(0)
    expect(alphaAt(layer, 3, 3)).toBe(255)
    s.undo()
    expect(alphaAt(layer, 1, 1)).toBe(255)
  })
})
