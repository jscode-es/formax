import { describe, expect, it } from 'vitest'
import { WeightSession } from '@/geometry/rig/weight-paint'

/** A strip of 11 vertex pairs along X (0…1), all weighted to bone 0 (bone 1's parent). */
function strip() {
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= 10; i++) pos.push(i / 10, 0, 0, i / 10, 0.1, 0)
  for (let i = 0; i < 10; i++) {
    const a = i * 2
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
  }
  const n = pos.length / 3
  const joints = new Uint32Array(n * 4)
  const weights = new Float32Array(n * 4)
  for (let v = 0; v < n; v++) weights[v * 4] = 1
  return new WeightSession(new Float32Array(pos), new Uint32Array(idx), joints, weights, Int32Array.from([-1, 0]))
}

const sum = (s: WeightSession, v: number) => s.weights[v * 4]! + s.weights[v * 4 + 1]! + s.weights[v * 4 + 2]! + s.weights[v * 4 + 3]!

describe('weight painting', () => {
  it('adds weight to a bone inside the brush, keeping each vertex normalised', () => {
    const s = strip()
    const changed = s.dab({ center: [1, 0, 0], radius: 0.25, bone: 1, strength: 0.5, mode: 'add', hardness: 1 })
    expect(changed.length).toBeGreaterThan(0)
    expect(s.weightOf(20, 1)).toBeCloseTo(0.5)
    expect(s.weightOf(20, 0)).toBeCloseTo(0.5)
    expect(s.weightOf(0, 1)).toBe(0)
    for (let v = 0; v < s.vertexCount; v++) expect(sum(s, v)).toBeCloseTo(1, 5)
  })

  it('gives removed weight to the parent and cannot strip a root bone', () => {
    const s = strip()
    s.dab({ center: [1, 0, 0], radius: 0.05, bone: 1, strength: 1, mode: 'add', hardness: 1 })
    expect(s.weightOf(20, 1)).toBeCloseTo(1)
    s.dab({ center: [1, 0, 0], radius: 0.05, bone: 1, strength: 0.4, mode: 'subtract', hardness: 1 })
    expect(s.weightOf(20, 1)).toBeCloseTo(0.6)
    expect(s.weightOf(20, 0)).toBeCloseTo(0.4)
    s.dab({ center: [0, 0, 0], radius: 0.05, bone: 0, strength: 1, mode: 'subtract', hardness: 1 })
    expect(s.weightOf(0, 0)).toBeCloseTo(1)
  })

  it('smooths towards the neighbours and undoes whole strokes', () => {
    const s = strip()
    s.beginStroke()
    s.dab({ center: [1, 0.05, 0], radius: 0.12, bone: 1, strength: 1, mode: 'add', hardness: 1 })
    s.endStroke()
    const edge = s.weightOf(18, 1) // x = 0.9
    s.beginStroke()
    for (let i = 0; i < 5; i++) s.dab({ center: [0.85, 0.05, 0], radius: 0.2, bone: 1, strength: 0.5, mode: 'smooth', hardness: 1 })
    s.endStroke()
    expect(s.weightOf(16, 1)).toBeGreaterThan(0) // x = 0.8 received some
    expect(s.weightOf(18, 1)).toBeLessThan(edge)
    expect(s.undo()).toBe(true)
    expect(s.weightOf(16, 1)).toBe(0)
    expect(s.redo()).toBe(true)
    expect(s.weightOf(16, 1)).toBeGreaterThan(0)
  })

  it('shares weights between vertices at the same position', () => {
    const pos = new Float32Array([0, 0, 0, 0, 0, 0, 1, 0, 0])
    const w = new Float32Array(12)
    w[0] = w[4] = w[8] = 1
    const s = new WeightSession(pos, new Uint32Array([0, 1, 2]), new Uint32Array(12), w, Int32Array.from([-1, 0]))
    s.dab({ center: [0, 0, 0], radius: 0.1, bone: 1, strength: 0.3, mode: 'add', hardness: 1 })
    expect(s.weightOf(0, 1)).toBeCloseTo(0.3)
    expect(s.weightOf(1, 1)).toBeCloseTo(0.3)
    const out = new Float32Array(9)
    s.colors(1, out)
    expect(out[2]).toBeLessThan(out[8]!) // less blue where the bone has weight
  })
})
