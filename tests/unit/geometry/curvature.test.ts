import { describe, expect, it } from 'vitest'
import { curvatureMask, rasterCurvature, vertexCurvature } from '@/geometry/analysis/curvature'
import { createPrimitive } from '@/geometry/primitives'

describe('curvature', () => {
  it('is positive on the corners of a cube (convex) and zero-ish on a flat plane', () => {
    const cube = createPrimitive('cube')
    const c = vertexCurvature(cube)
    expect(Math.min(...c)).toBeGreaterThan(0)
    const plane = createPrimitive('plane')
    const p = vertexCurvature(plane)
    expect(Math.max(...Array.from(p, Math.abs))).toBeLessThan(1e-6)
  })

  it('is negative inside a cube seen from inside (flipped winding = cavity)', () => {
    const cube = createPrimitive('cube')
    const flipped = cube.indices.slice()
    for (let t = 0; t < flipped.length; t += 3) [flipped[t + 1], flipped[t + 2]] = [flipped[t + 2]!, flipped[t + 1]!]
    const c = vertexCurvature({ positions: cube.positions, indices: flipped })
    expect(Math.max(...c)).toBeLessThan(0)
  })

  it('is everywhere convex on a torus but strongest on the outer rim', () => {
    const torus = createPrimitive('torus')
    const c = vertexCurvature(torus)
    let outer = -Infinity, inner = Infinity, minAll = Infinity
    let rMax = 0, rMin = Infinity
    for (let i = 0; i < c.length; i++) {
      const r = Math.hypot(torus.positions[i * 3]!, torus.positions[i * 3 + 2]!)
      rMax = Math.max(rMax, r)
      rMin = Math.min(rMin, r)
    }
    for (let i = 0; i < c.length; i++) {
      const r = Math.hypot(torus.positions[i * 3]!, torus.positions[i * 3 + 2]!)
      if (r > rMax - 1e-3) outer = Math.max(outer, c[i]!)
      if (r < rMin + 1e-3) inner = Math.min(inner, c[i]!)
      minAll = Math.min(minAll, c[i]!)
    }
    expect(minAll).toBeGreaterThan(0)
    expect(outer).toBeGreaterThan(inner)
  })

  it('turns curvature into a convex or concave mask', () => {
    const c = Float32Array.from([-1, -0.5, 0, 0.5, 1])
    expect(Array.from(curvatureMask(c, 'convex'))).toEqual([0, 0, 0, 0.5, 1])
    expect(Array.from(curvatureMask(c, 'concave'))).toEqual([1, 0.5, 0, 0, 0])
    expect(curvatureMask(c, 'convex', 2)[3]).toBeCloseTo(0.25)
  })

  it('rasterizes values over the UV layout as grey', () => {
    const uvs = Float32Array.from([0, 0, 1, 0, 0, 1])
    const { rgba, mask } = rasterCurvature(uvs, Uint32Array.from([0, 1, 2]), Float32Array.from([1, 1, 1]), 8)
    expect(mask[0]).toBe(1)
    expect(rgba[0]).toBe(255)
    expect(mask[63]).toBe(0)
  })
})
