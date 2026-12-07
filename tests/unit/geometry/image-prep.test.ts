import { describe, expect, it } from 'vitest'
import { analyzeImage, framePlan, type RgbaImage } from '@/geometry/raster/image-prep'

function canvas(w: number, h: number, bg: [number, number, number, number]): RgbaImage {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let p = 0; p < w * h; p++) data.set(bg, p * 4)
  return { width: w, height: h, data }
}
function rect(img: RgbaImage, x: number, y: number, w: number, h: number, color: (x: number, y: number) => [number, number, number, number]) {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) img.data.set(color(i, j), (j * img.width + i) * 4)
}
const checker = (x: number, y: number): [number, number, number, number] => ((x >> 2) + (y >> 2)) % 2 ? [200, 60, 40, 255] : [40, 40, 160, 255]

describe('image preparation', () => {
  it('accepts a sharp centred object on white', () => {
    const img = canvas(1024, 1024, [255, 255, 255, 255])
    rect(img, 300, 250, 400, 500, checker)
    const r = analyzeImage(img)
    expect(r.issues).toEqual([])
    expect(r.box!.x).toBeGreaterThanOrEqual(296)
    expect(r.box!.w).toBeGreaterThan(390)
    expect(r.pieces).toBe(1)
  })
  it('flags low resolution, cut-off and several objects', () => {
    const img = canvas(400, 400, [255, 255, 255, 255])
    rect(img, 0, 100, 60, 60, () => [90, 90, 90, 255])
    rect(img, 250, 250, 60, 60, () => [90, 90, 90, 255])
    const r = analyzeImage(img)
    expect(r.issues).toEqual(expect.arrayContaining(['lowResolution', 'touchesEdge', 'severalObjects']))
  })
  it('flags a blurry image', () => {
    const img = canvas(1024, 1024, [255, 255, 255, 255])
    // A soft blob: brightness falls off smoothly, no sharp edges.
    rect(img, 0, 0, 1024, 1024, (x, y) => {
      const d = Math.hypot(x - 512, y - 512) / 400
      const v = Math.round(255 * Math.min(1, d * d))
      return [v, v, v, 255]
    })
    expect(analyzeImage(img).issues).toContain('blurry')
  })
  it('uses transparency as the mask', () => {
    const img = canvas(800, 800, [0, 0, 0, 0])
    rect(img, 200, 200, 400, 400, checker)
    const r = analyzeImage(img)
    expect(r.hasAlpha).toBe(true)
    expect(r.issues).not.toContain('busyBackground')
  })
  it('frames the object centred with a margin', () => {
    const plan = framePlan({ width: 2000, height: 1000, box: { x: 100, y: 200, w: 800, h: 400 } }, 0.1)
    expect(plan.side).toBe(1000)
    expect(plan.dest.w).toBeCloseTo(800)
    expect(plan.dest.x).toBeCloseTo(100)
    expect(plan.dest.y).toBeCloseTo(300)
  })
})
