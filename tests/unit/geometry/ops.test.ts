import { describe, expect, it } from 'vitest'
import { flatNormals, mergeByDistance, smoothNormals } from '@/geometry/mesh/ops'
import { createCube, createSphere } from '@/geometry/primitives'

describe('mesh ops', () => {
  it('flatNormals splits every triangle', () => {
    const cube = createCube()
    const flat = flatNormals(cube)
    expect(flat.positions.length).toBe(12 * 9)
    expect(flat.indices.length).toBe(36)
    // Each triangle's 3 normals are identical.
    for (let t = 0; t < 12; t++) {
      const n = flat.normals!.slice(t * 9, t * 9 + 9)
      expect([n[3], n[4], n[5]]).toEqual([n[0], n[1], n[2]])
    }
  })

  it('mergeByDistance welds the cube corners (24 → 8)', () => {
    const { mesh, removed } = mergeByDistance(createCube(), 1e-4)
    expect(mesh.positions.length / 3).toBe(8)
    expect(removed).toBe(16)
    expect(mesh.indices.length).toBe(36)
  })

  it('mergeByDistance removes degenerate triangles', () => {
    // Huge distance collapses the sphere into a point: no triangles left.
    const { mesh } = mergeByDistance(createSphere(), 10)
    expect(mesh.indices.length).toBe(0)
  })

  it('smoothNormals keeps geometry and returns unit normals', () => {
    const s = smoothNormals(flatNormals(createSphere()))
    expect(s.normals!.length).toBe(s.positions.length)
    expect(Math.hypot(s.normals![0]!, s.normals![1]!, s.normals![2]!)).toBeCloseTo(1, 4)
  })
})
