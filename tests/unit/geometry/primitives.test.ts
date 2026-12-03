import { describe, expect, it } from 'vitest'
import { computeBounds, triangleCount, vertexCount } from '@/geometry/mesh/mesh-data'
import { createPrimitive, type PrimitiveKind } from '@/geometry/primitives'

const KINDS: PrimitiveKind[] = ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane']

describe('primitives', () => {
  it.each(KINDS)('%s has consistent buffers', (kind) => {
    const m = createPrimitive(kind)
    const v = vertexCount(m)
    expect(v).toBeGreaterThan(0)
    expect(triangleCount(m)).toBeGreaterThan(0)
    expect(m.normals?.length).toBe(m.positions.length)
    expect(m.uvs?.length).toBe(v * 2)
    for (const i of m.indices) expect(i).toBeLessThan(v)
  })

  it.each(KINDS)('%s normals are unit length', (kind) => {
    const n = createPrimitive(kind).normals!
    for (let i = 0; i < n.length; i += 3) expect(Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!)).toBeCloseTo(1, 4)
  })

  it('cube is 1 unit, 24 vertices, 12 triangles', () => {
    const m = createPrimitive('cube')
    expect(vertexCount(m)).toBe(24)
    expect(triangleCount(m)).toBe(12)
    expect(computeBounds(m)).toEqual({ min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] })
  })

  it('plane is flat on Y', () => {
    const { min, max } = computeBounds(createPrimitive('plane'))
    expect(min[1]).toBe(0)
    expect(max[1]).toBe(0)
  })
})
