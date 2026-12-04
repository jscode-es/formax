import { describe, expect, it } from 'vitest'
import { refineRegion } from '@/geometry/sculpt/refine'

/** n×n grid of quads over [-1, 1]² (y = 0). */
function grid(n: number) {
  const positions = new Float32Array((n + 1) * (n + 1) * 3)
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) positions.set([-1 + (2 * i) / n, 0, -1 + (2 * j) / n], (j * (n + 1) + i) * 3)
  const indices: number[] = []
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i
      indices.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2)
    }
  return { positions, indices: Uint32Array.from(indices) }
}

const area = (p: Float32Array, t: Uint32Array) => {
  let s = 0
  for (let k = 0; k < t.length; k += 3) {
    const a = t[k]! * 3, b = t[k + 1]! * 3, c = t[k + 2]! * 3
    const ux = p[b]! - p[a]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vz = p[c + 2]! - p[a + 2]!
    s += Math.abs(ux * vz - uz * vx) / 2
  }
  return s
}

describe('adaptive refinement (dyntopo lite)', () => {
  it('splits only around the stroke, without cracks, keeping the surface', () => {
    const g = grid(8)
    const region = new Uint8Array(g.positions.length / 3)
    // Vertices near the centre were touched.
    for (let v = 0; v < region.length; v++) if (Math.hypot(g.positions[v * 3]!, g.positions[v * 3 + 2]!) < 0.3) region[v] = 1
    const colors = new Float32Array(region.length * 3).fill(0.5)
    const r = refineRegion({ ...g, region, attributes: [{ data: colors, stride: 3 }] }, { maxEdge: 0.1 })
    expect(r.splits).toBeGreaterThan(0)
    expect(r.indices.length).toBeGreaterThan(g.indices.length)
    expect(area(r.positions, r.indices)).toBeCloseTo(4, 5)
    expect(r.attributes[0]!.length).toBe(r.positions.length)
    expect(r.attributes[0]!.every((c) => c === 0.5)).toBe(true)

    // No cracks: every edge with one triangle lies on the grid's outer border.
    const use = new Map<string, number>()
    for (let k = 0; k < r.indices.length; k += 3)
      for (let e = 0; e < 3; e++) {
        const a = r.indices[k + e]!, b = r.indices[k + ((e + 1) % 3)]!
        const key = a < b ? `${a}_${b}` : `${b}_${a}`
        use.set(key, (use.get(key) ?? 0) + 1)
      }
    for (const [key, n] of use) {
      expect(n).toBeLessThan(3)
      if (n === 1) {
        const [a, b] = key.split('_').map(Number) as [number, number]
        const onBorder = (v: number) => Math.abs(Math.abs(r.positions[v * 3]!) - 1) < 1e-6 || Math.abs(Math.abs(r.positions[v * 3 + 2]!) - 1) < 1e-6
        expect(onBorder(a) && onBorder(b)).toBe(true)
      }
    }
    // Far from the stroke nothing changed: the corner triangle is still there.
    expect(Array.from(r.indices.slice(0, 3))).toEqual(Array.from(g.indices.slice(0, 3)))

    // Edges of triangles at the centre are now short.
    const P = (v: number) => [r.positions[v * 3]!, r.positions[v * 3 + 2]!] as const
    for (let k = 0; k < r.indices.length; k += 3) {
      const tri = [r.indices[k]!, r.indices[k + 1]!, r.indices[k + 2]!]
      if (!tri.every((v) => Math.hypot(...P(v)) < 0.1)) continue
      for (let e = 0; e < 3; e++) {
        const [ax, az] = P(tri[e]!), [bx, bz] = P(tri[(e + 1) % 3]!)
        expect(Math.hypot(ax - bx, az - bz)).toBeLessThan(0.1 + 1e-6)
      }
    }
  })

  it('does nothing when edges are already short enough', () => {
    const g = grid(4)
    const r = refineRegion({ ...g, region: new Uint8Array(g.positions.length / 3).fill(1) }, { maxEdge: 10 })
    expect(r.splits).toBe(0)
    expect(r.indices.length).toBe(g.indices.length)
  })
})
