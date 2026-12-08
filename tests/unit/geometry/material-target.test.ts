import { describe, expect, it } from 'vitest'
import { MaterialTarget } from '@/geometry/paint/material-target'
import { PaintSession } from '@/geometry/paint/paint-session'

function quad(size = 64) {
  const mesh = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  }
  return new PaintSession(mesh, size, size, new Uint8ClampedArray(size * size * 4).fill(0))
}

const px = (s: PaintSession, x: number, y: number) => Array.from(s.data.subarray((y * s.width + x) * 4, (y * s.width + x) * 4 + 3))

describe('whole-material painting', () => {
  it('paints every channel with the same stroke and its own value', () => {
    const color = quad(), rough = quad(), metal = quad()
    const t = new MaterialTarget(color, [
      { target: rough, color: () => [200, 200, 200] },
      { target: metal, color: () => [255, 255, 255] },
    ])
    t.beginStroke()
    t.dab({ center: [0.5, 0.5, 0], radius: 0.1, color: [255, 0, 0], opacity: 1, hardness: 1 })
    t.endStroke()
    expect(px(color, 32, 32)).toEqual([255, 0, 0])
    expect(px(rough, 32, 32)).toEqual([200, 200, 200])
    expect(px(metal, 32, 32)).toEqual([255, 255, 255])
    expect(px(rough, 2, 2)).toEqual([0, 0, 0])
  })

  it('undoes and redoes a stroke on every channel it touched', () => {
    const color = quad(), rough = quad()
    const t = new MaterialTarget(color, [{ target: rough, color: () => [128, 128, 128] }])
    t.beginStroke()
    t.dab({ center: [0.5, 0.5, 0], radius: 0.1, color: [0, 255, 0], opacity: 1, hardness: 1 })
    t.endStroke()
    expect(t.canUndo).toBe(true)
    t.undo()
    expect(px(color, 32, 32)).toEqual([0, 0, 0])
    expect(px(rough, 32, 32)).toEqual([0, 0, 0])
    t.redo()
    expect(px(rough, 32, 32)).toEqual([128, 128, 128])
  })

  it('leaves the companions alone while the colour brush works on a mask', () => {
    const color = quad(), rough = quad()
    const t = new MaterialTarget(color, [{ target: rough, color: () => [128, 128, 128] }], () => false)
    t.beginStroke()
    t.dab({ center: [0.5, 0.5, 0], radius: 0.1, color: [0, 0, 0], opacity: 1, hardness: 1 })
    t.endStroke()
    expect(px(rough, 32, 32)).toEqual([0, 0, 0])
  })
})
