import { describe, expect, it } from 'vitest'
import { TriangleBVH } from '@/geometry/spatial/bvh'

describe('triangle BVH', () => {
  it('hits the nearest triangle with an axis-parallel ray through a box face', () => {
    // Two quads facing +Z at z = 0.5 and z = -0.5, both with an edge on x = 0 (the ray's x).
    const quad = (z: number) => [0, 0, z, 1, 0, z, 1, 1, z, 0, 1, z]
    const positions = new Float32Array([...quad(0.5), ...quad(-0.5)])
    const indices = new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
    const bvh = new TriangleBVH(positions, indices)
    const hit = bvh.raycast(0, 0.5, 5, 0, 0, -1, 0, Infinity)
    expect(hit).not.toBeNull()
    expect(hit!.t).toBeCloseTo(4.5)
  })
})
