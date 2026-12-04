import { describe, expect, it } from 'vitest'
import { BASE_LAYER, LayerStack } from '@/geometry/paint/layer-stack'

const mesh = {
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
  uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
}
const S = 32
const gray = (v: number) => {
  const a = new Uint8ClampedArray(S * S * 4)
  for (let i = 0; i < S * S; i++) a.set([v, v, v, 255], i * 4)
  return a
}
const at = (s: LayerStack, x: number, y: number) => Array.from(s.display.subarray((y * S + x) * 4, (y * S + x) * 4 + 3))
const dab = (s: LayerStack, color: [number, number, number], opts: { erase?: boolean; opacity?: number } = {}) =>
  s.dab({ center: [0.5, 0.5, 0], radius: 0.2, color, opacity: opts.opacity ?? 1, hardness: 1, erase: opts.erase })

describe('paint layer stack', () => {
  it('paints the base when there are no layers', () => {
    const s = new LayerStack(mesh, S, S, gray(100))
    expect(at(s, 16, 16)).toEqual([100, 100, 100])
    dab(s, [200, 0, 0])
    s.endStroke()
    expect(at(s, 16, 16)).toEqual([200, 0, 0])
  })

  it('composites layers over the base with opacity, blend and visibility', () => {
    const s = new LayerStack(mesh, S, S, gray(100))
    s.addLayer('l1', 'Capa 1')
    dab(s, [200, 200, 200])
    s.endStroke()
    expect(at(s, 16, 16)).toEqual([200, 200, 200])
    expect(at(s, 1, 1)).toEqual([100, 100, 100]) // unpainted layer texels are transparent
    s.setLayer('l1', { opacity: 0.5 })
    expect(at(s, 16, 16)).toEqual([150, 150, 150])
    s.setLayer('l1', { opacity: 1, blend: 'multiply' })
    expect(at(s, 16, 16)[0]).toBe(Math.round((100 * 200) / 255))
    s.setLayer('l1', { visible: false })
    expect(at(s, 16, 16)).toEqual([100, 100, 100])
    // The base itself is untouched by layer strokes.
    expect(s.base.data[(16 * S + 16) * 4]).toBe(100)
  })

  it('hides a layer where its mask is black and erases layer coverage', () => {
    const s = new LayerStack(mesh, S, S, gray(0))
    s.addLayer('l1', 'Capa')
    dab(s, [255, 255, 255])
    s.endStroke()
    s.addMask('l1')
    expect(s.focus).toEqual({ layer: 'l1', target: 'mask' })
    dab(s, [0, 0, 0]) // paint black on the mask
    s.endStroke()
    expect(at(s, 16, 16)).toEqual([0, 0, 0])
    s.undo() // mask stroke
    expect(at(s, 16, 16)).toEqual([255, 255, 255])
    s.setFocus({ layer: 'l1', target: 'content' })
    dab(s, [0, 0, 0], { erase: true })
    s.endStroke()
    expect(at(s, 16, 16)).toEqual([0, 0, 0])
  })

  it('undoes and redoes in one order across layers', () => {
    const s = new LayerStack(mesh, S, S, gray(10))
    dab(s, [50, 50, 50])
    s.endStroke() // base
    s.addLayer('l1', 'Capa')
    dab(s, [90, 90, 90])
    s.endStroke() // layer
    expect(at(s, 16, 16)[0]).toBe(90)
    s.undo()
    expect(at(s, 16, 16)[0]).toBe(50)
    s.undo()
    expect(at(s, 16, 16)[0]).toBe(10)
    expect(s.canUndo).toBe(false)
    s.redo()
    s.redo()
    expect(at(s, 16, 16)[0]).toBe(90)
  })

  it('moves, removes and exports layers', () => {
    const s = new LayerStack(mesh, S, S, gray(0))
    s.addLayer('a', 'A')
    dab(s, [255, 0, 0])
    s.endStroke()
    s.addLayer('b', 'B')
    dab(s, [0, 0, 255])
    s.endStroke()
    expect(at(s, 16, 16)).toEqual([0, 0, 255])
    s.moveLayer('b', -1)
    expect(s.layers.map((l) => l.id)).toEqual(['b', 'a'])
    expect(at(s, 16, 16)).toEqual([255, 0, 0])
    const out = s.export(0)
    expect(out.layers.map((l) => l.info.id)).toEqual(['b', 'a'])
    expect(out.flat[(16 * S + 16) * 4]).toBe(255)
    s.removeLayer('a')
    expect(at(s, 16, 16)).toEqual([0, 0, 255])
    expect(s.focus.layer).toBe('b')
    s.removeLayer('b')
    expect(s.focus.layer).toBe(BASE_LAYER)
  })

  it('restores layers from saved texels', () => {
    const tex = new Uint8ClampedArray(S * S * 4)
    tex.set([0, 255, 0, 255], (16 * S + 16) * 4)
    const s = new LayerStack(mesh, S, S, gray(0), [{ id: 'x', name: 'X', texels: tex }])
    expect(at(s, 16, 16)).toEqual([0, 255, 0])
    expect(s.focus).toEqual({ layer: 'x', target: 'content' })
  })
})
