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

  it('closed primitives wind counter-clockwise from outside (positive volume, faces agree with normals)', () => {
    for (const kind of ['cube', 'sphere', 'cylinder', 'cone', 'torus'] as const) {
      const m = createPrimitive(kind)
      const p = m.positions, t = m.indices, n = m.normals!
      let volume = 0
      let against = 0
      for (let i = 0; i < t.length; i += 3) {
        const a = t[i]! * 3, b = t[i + 1]! * 3, c = t[i + 2]! * 3
        volume += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6
        const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
        const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
        const dot = (uy * vz - uz * vy) * (n[a]! + n[b]! + n[c]!) + (uz * vx - ux * vz) * (n[a + 1]! + n[b + 1]! + n[c + 1]!) + (ux * vy - uy * vx) * (n[a + 2]! + n[b + 2]! + n[c + 2]!)
        if (dot < -1e-12) against++
      }
      expect(volume).toBeGreaterThan(0)
      expect(against).toBe(0)
    }
  })
})
