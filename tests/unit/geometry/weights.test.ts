import { describe, expect, it } from 'vitest'
import { boneSide } from '@/geometry/rig/naming'
import { computeSkinWeights } from '@/geometry/rig/weights'

const bones = [
  { head: [0, 0, 0] as [number, number, number], tail: [0, 1, 0] as [number, number, number] },
  { head: [0, 1, 0] as [number, number, number], tail: [0, 2, 0] as [number, number, number] },
]

describe('automatic skin weights', () => {
  it('gives each vertex to its nearest bone, blends at the joint and sums to 1', () => {
    const pos = new Float32Array([0.1, 0.2, 0, 0.1, 1.8, 0, 0.1, 1.0, 0])
    const { joints, weights } = computeSkinWeights(pos, new Uint32Array([0, 1, 2]), bones)
    expect(joints[0]).toBe(0)
    expect(weights[0]).toBeGreaterThan(0.9)
    expect(joints[4]).toBe(1)
    expect(weights[4]).toBeGreaterThan(0.9)
    // At the joint both bones share the vertex.
    expect(weights[8]!).toBeGreaterThan(0.3)
    expect(weights[8]!).toBeLessThan(0.7)
    for (let v = 0; v < 3; v++) expect(weights[v * 4]! + weights[v * 4 + 1]! + weights[v * 4 + 2]! + weights[v * 4 + 3]!).toBeCloseTo(1, 5)
  })

  it('shares weights between vertices at the same position (UV seams) and smooths', () => {
    const pos = new Float32Array([0.1, 0.9, 0, 0.1, 0.9, 0, 0.1, 1.2, 0])
    const raw = computeSkinWeights(pos, new Uint32Array([0, 1, 2]), bones)
    expect(Array.from(raw.weights.subarray(0, 4))).toEqual(Array.from(raw.weights.subarray(4, 8)))
    const smooth = computeSkinWeights(pos, new Uint32Array([0, 1, 2]), bones, { smoothPasses: 5 })
    // Smoothing pulls the two welded vertices towards each other's weights.
    const top = (w: Float32Array, j: Uint32Array, v: number, bone: number) => {
      for (let k = 0; k < 4; k++) if (j[v * 4 + k] === bone) return w[v * 4 + k]!
      return 0
    }
    expect(Math.abs(top(smooth.weights, smooth.joints, 0, 0) - top(smooth.weights, smooth.joints, 2, 0))).toBeLessThan(Math.abs(top(raw.weights, raw.joints, 0, 0) - top(raw.weights, raw.joints, 2, 0)))
  })
})

describe('weight reach', () => {
  it('gives nothing to bones much farther than the nearest one', () => {
    // A long foot bone and a small toe bone ahead of it: the heel must not follow the toes.
    const foot = [
      { head: [0, 0.1, 0] as [number, number, number], tail: [0, 0, 0.1] as [number, number, number] },
      { head: [0, 0, 0.1] as [number, number, number], tail: [0, 0, 0.15] as [number, number, number] },
    ]
    const heel = new Float32Array([0, 0, -0.05])
    const { joints, weights } = computeSkinWeights(heel, new Uint32Array([0, 0, 0]), foot)
    for (let k = 0; k < 4; k++) if (joints[k] === 1) expect(weights[k]).toBe(0)
  })
})

describe('limb sides', () => {
  it('a vertex between two close legs takes weight only from its own side', () => {
    // Two parallel "legs" 0.1 apart; a vertex just left of the middle.
    const positions = new Float32Array([0.005, 0.5, 0, -0.3, 0.5, 0])
    const indices = new Uint32Array([0, 1, 0])
    const bones = [
      { head: [0.05, 1, 0] as [number, number, number], tail: [0.05, 0, 0] as [number, number, number], side: 'L' as const },
      { head: [-0.05, 1, 0] as [number, number, number], tail: [-0.05, 0, 0] as [number, number, number], side: 'R' as const },
    ]
    const { joints, weights } = computeSkinWeights(positions, indices, bones)
    expect(joints[0]).toBe(0)
    expect(weights[0]).toBeCloseTo(1, 5)
    const sided = computeSkinWeights(positions, indices, bones.map(({ head, tail }) => ({ head, tail })))
    expect(sided.weights[1]).toBeGreaterThan(0.2) // without sides both legs pull it
  })

  it('reads the side from ForMax, Mixamo and generic names', () => {
    expect(boneSide('Foot.L')).toBe('L')
    expect(boneSide('mixamorig:RightFoot')).toBe('R')
    expect(boneSide('thigh_l')).toBe('L')
    expect(boneSide('Hips')).toBeUndefined()
    expect(boneSide('Spine')).toBeUndefined()
  })
})
