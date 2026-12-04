import { describe, expect, it } from 'vitest'
import { compareMeshes } from '@/geometry/analysis/compare'
import { createSphere } from '@/geometry/primitives'

describe('surface comparison', () => {
  it('is zero for the same mesh and grows with the deviation', () => {
    const fine = createSphere(1, 64, 32)
    const same = compareMeshes(fine, fine)
    expect(same.stats.hausdorff).toBeLessThan(1e-6)
    expect(same.distances.length).toBe(fine.positions.length / 3)
    // A coarse sphere cuts inside the fine one between its vertices.
    const coarse = createSphere(1, 8, 4)
    const r = compareMeshes(fine, coarse)
    expect(r.stats.hausdorff).toBeGreaterThan(0.05)
    expect(r.stats.mean).toBeLessThan(r.stats.hausdorff)
    expect(r.stats.p95).toBeLessThanOrEqual(r.stats.hausdorff + 1e-9)
    expect(r.stats.size).toBeCloseTo(Math.sqrt(12), 1)
    // A sphere 10 % bigger is 0.1 away everywhere.
    const big = createSphere(1.1, 64, 32)
    const b = compareMeshes(fine, big)
    expect(b.stats.mean).toBeCloseTo(0.1, 2)
  })
})
