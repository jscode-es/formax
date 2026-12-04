import { describe, expect, it } from 'vitest'
import { createSphere } from '@/geometry/primitives'
import { addFace, borderEdges, borderVertices, closestOnTriangle, mirrorCorners, projectOnto, ReferenceSurface, relax, stripCorners, vertexNear } from '@/geometry/retopo/retopo'

describe('manual retopology', () => {
  it('finds the closest point on triangles and on the reference surface', () => {
    const q = closestOnTriangle([0.2, 0.2, 1], [0, 0, 0], [1, 0, 0], [0, 1, 0])
    expect([q[0], q[1], q[2]].map((x) => Math.round(x * 1e6) / 1e6)).toEqual([0.2, 0.2, 0])
    expect(closestOnTriangle([2, -1, 0], [0, 0, 0], [1, 0, 0], [0, 1, 0])).toEqual([1, 0, 0])
    const sphere = createSphere(1, 48, 24)
    const ref = new ReferenceSurface(sphere.positions, sphere.indices)
    const h = ref.closest([0, 2, 0], 3)!
    expect(Math.hypot(...h.point)).toBeCloseTo(1, 2)
    expect(h.normal[1]).toBeGreaterThan(0.9) // outward at the top
    expect(ref.closest([0, 10, 0], 1)).toBeNull()
  })

  it('adds quads that share clicked vertices and face like the reference', () => {
    let m = addFace(null, [{ position: [0, 0, 0] }, { position: [1, 0, 0] }, { position: [1, 0, 1] }, { position: [0, 0, 1] }], [0, 1, 0])!
    expect(m.positions.length / 3).toBe(4)
    expect(m.indices.length).toBe(6)
    // Normal of the first triangle points up (+Y) like `up`.
    const P = (i: number) => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!]
    const [a, b, c] = [P(m.indices[0]!), P(m.indices[1]!), P(m.indices[2]!)]
    const ny = (b[2]! - a[2]!) * (c[0]! - a[0]!) - (b[0]! - a[0]!) * (c[2]! - a[2]!)
    expect(ny).toBeGreaterThan(0)
    // A second quad reusing two vertices adds only two.
    m = addFace(m, [{ vertex: 1 }, { position: [2, 0, 0] }, { position: [2, 0, 1] }, { vertex: 2 }], [0, 1, 0])!
    expect(m.positions.length / 3).toBe(6)
    expect(m.indices.length).toBe(12)
    expect(addFace(m, [{ vertex: 0 }, { vertex: 0 }, { vertex: 1 }], [0, 1, 0])).toBeNull()
    expect(borderVertices(m).size).toBe(6)
  })

  it('relaxes inner vertices and keeps the mesh on the reference', () => {
    const sphere = createSphere(1, 48, 24)
    const ref = new ReferenceSurface(sphere.positions, sphere.indices)
    // 3 × 3 patch of quads near the top, with the middle vertices pushed off-centre.
    const pts: [number, number, number][] = []
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) pts.push([-0.3 + 0.2 * i + (i === 1 && j === 1 ? 0.08 : 0), 1, -0.3 + 0.2 * j])
    // Grid index → retopo vertex, filled as the quads are clicked.
    const made = new Map<number, number>()
    let m: ReturnType<typeof addFace> = null
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        const grid = [j * 4 + i, j * 4 + i + 1, (j + 1) * 4 + i + 1, (j + 1) * 4 + i]
        const before = m ? m.positions.length / 3 : 0
        const fresh = grid.filter((k) => !made.has(k))
        m = addFace(m, grid.map((k) => (made.has(k) ? { vertex: made.get(k)! } : { position: pts[k]! })), [0, 1, 0])
        fresh.forEach((k, n) => made.set(k, before + n))
      }
    }
    expect(m!.positions.length / 3).toBe(16)
    expect(m).not.toBeNull()
    const out = relax(m!, ref, { iterations: 5, strength: 0.5, offset: 0.01, maxDist: 1 })
    for (let v = 0; v < out.positions.length / 3; v++) expect(Math.hypot(out.positions[v * 3]!, out.positions[v * 3 + 1]!, out.positions[v * 3 + 2]!)).toBeCloseTo(1.01, 2)
    const projected = projectOnto(Float32Array.from([0, 3, 0]), ref, 0, 5)
    expect(projected[1]).toBeCloseTo(1, 2)
  })
})

describe('symmetric retopology', () => {
  it('mirrors a face across X, reusing vertices that are already mirrored', () => {
    const m = addFace(null, [{ position: [0.5, 0, 0] }, { position: [1, 0, 0] }, { position: [1, 0, 1] }, { position: [0.5, 0, 1] }], [0, 1, 0])!
    const mirrored = mirrorCorners(m, [{ vertex: 0 }, { vertex: 1 }, { vertex: 2 }, { vertex: 3 }], 1e-6)!
    expect(mirrored.every((c) => 'position' in c)).toBe(true)
    expect('position' in mirrored[1]! && mirrored[1].position[0]).toBe(-1)
    const both = addFace(m, mirrored, [0, 1, 0])!
    expect(both.positions.length / 3).toBe(8)
    // A face on the plane has no mirror; a vertex at a mirrored spot is reused.
    expect(mirrorCorners(null, [{ position: [0, 0, 0] }, { position: [0, 1, 0] }, { position: [0, 1, 1] }], 1e-6)).toBeNull()
    const again = mirrorCorners(both, [{ vertex: 0 }, { vertex: 1 }, { vertex: 2 }], 1e-6)!
    expect(again.every((c) => 'vertex' in c)).toBe(true)
    expect(vertexNear(both.positions, [-1, 0, 0], 1e-6)).toBeGreaterThan(3)
  })

  it('grows quad strips from border edges, on the surface, and closes onto existing vertices', () => {
    const sphere = createSphere(1, 64, 32)
    const ref = new ReferenceSurface(sphere.positions, sphere.indices)
    let m = addFace(null, [{ position: [-0.1, 1, -0.1] }, { position: [0.1, 1, -0.1] }, { position: [0.1, 1, 0.1] }, { position: [-0.1, 1, 0.1] }], [0, 1, 0])!
    expect(borderEdges(m)).toHaveLength(4)
    // Drag the +Z edge (2–3) by 0.2 in Z.
    const s1 = stripCorners(m, 2, 3, [0, 0, 0.2], ref, 0.001, 2)!
    expect(s1.corners.slice(0, 2)).toEqual([{ vertex: 2 }, { vertex: 3 }])
    m = addFace(m, s1.corners, s1.up)!
    expect(m.positions.length / 3).toBe(6)
    expect(m.indices.length).toBe(12)
    for (let v = 4; v < 6; v++) expect(Math.hypot(m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!)).toBeCloseTo(1.001, 2)
    expect(borderEdges(m)).toHaveLength(6)
    // Dragging an edge onto existing vertices reuses them (no new vertex).
    const s2 = stripCorners(m, 1, 2, [-0.2, 0, 0], ref, 0.001, 2)!
    expect(s2.corners.filter((c) => 'vertex' in c)).toHaveLength(4)
    // Too short a drag does nothing.
    expect(stripCorners(m, 2, 3, [0, 0, 0.001], ref, 0.001, 2)).toBeNull()
  })
})
