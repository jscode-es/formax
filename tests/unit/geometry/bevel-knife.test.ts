import { describe, expect, it } from 'vitest'
import { edgeKey, edges, fromMeshData, type EditMesh } from '@/geometry/edit/edit-mesh'
import { bevelEdges, connectVertices } from '@/geometry/edit/edit-ops'
import { createPrimitive } from '@/geometry/primitives'

const cube = () => fromMeshData(createPrimitive('cube'))

/** Closed and consistently wound: every directed edge appears once and has its reverse. */
function isClosedManifold(e: EditMesh): boolean {
  const directed = new Map<string, number>()
  for (const loop of e.faces) loop.forEach((v, i) => {
    const k = `${v}>${loop[(i + 1) % loop.length]}`
    directed.set(k, (directed.get(k) ?? 0) + 1)
  })
  for (const [k, n] of directed) {
    const [a, b] = k.split('>')
    if (n !== 1 || directed.get(`${b}>${a}`) !== 1) return false
  }
  return e.faces.every((l) => l.length >= 3 && new Set(l).size === l.length)
}

describe('bevel', () => {
  it('bevels one cube edge into a closed mesh with a new strip', () => {
    const e = cube()
    expect(e.faces).toHaveLength(6)
    const { mesh, faces } = bevelEdges(e, [edges(e)[0]!], 0.1)
    expect(mesh.faces).toHaveLength(7)
    expect(mesh.positions.length / 3).toBe(10)
    expect(faces).toHaveLength(1)
    expect(isClosedManifold(mesh)).toBe(true)
  })

  it('bevels all cube edges, filling the corners', () => {
    const e = cube()
    const { mesh } = bevelEdges(e, edges(e), 0.1)
    expect(mesh.faces).toHaveLength(6 + 12 + 8)
    expect(mesh.positions.length / 3).toBe(24)
    expect(isClosedManifold(mesh)).toBe(true)
  })

  it('bevels a loop of edges (the 4 vertical edges)', () => {
    const e = cube()
    // Vertical edges join vertices with different y and equal x/z.
    const vertical = edges(e).filter((k) => {
      const [a, b] = k.split('_').map(Number) as [number, number]
      return e.positions[a * 3] === e.positions[b * 3] && e.positions[a * 3 + 2] === e.positions[b * 3 + 2]
    })
    expect(vertical).toHaveLength(4)
    const { mesh } = bevelEdges(e, vertical, 0.1)
    expect(mesh.faces).toHaveLength(10)
    expect(isClosedManifold(mesh)).toBe(true)
  })

  it('rounds a bevel with several segments, closed and without T-junctions', () => {
    const e = cube()
    const { mesh, faces } = bevelEdges(e, [edges(e)[0]!], 0.1, 4)
    expect(faces).toHaveLength(4)
    expect(mesh.faces).toHaveLength(6 + 4)
    expect(mesh.positions.length / 3).toBe(10 + 2 * 3)
    expect(isClosedManifold(mesh)).toBe(true)
    // The rounded rows bulge outwards from the flat chamfer (whose points have |a| + |b| = 0.9
    // on the two axes across the edge) towards the original edge.
    const across = (v: number) => {
      const abs = [0, 1, 2].map((a) => Math.abs(mesh.positions[v * 3 + a]!)).sort((x, y) => x - y)
      return abs[0]! + abs[1]!
    }
    const strip = mesh.faces[faces[1]!]!
    expect(strip.some((v) => across(v) > 0.9 + 1e-6)).toBe(true)
    expect(strip.every((v) => across(v) < 1 + 1e-9)).toBe(true)
  })

  it('rounds every cube edge into a closed mesh, corners included', () => {
    const e = cube()
    const { mesh, faces } = bevelEdges(e, edges(e), 0.1, 3)
    expect(faces).toHaveLength(36)
    expect(isClosedManifold(mesh)).toBe(true)
    // The flat corner triangle has x + y + z = 1.3; the rounded patch bulges towards the corner (1.5).
    let most = 0
    for (let v = 0; v < mesh.positions.length / 3; v++) most = Math.max(most, mesh.positions[v * 3]! + mesh.positions[v * 3 + 1]! + mesh.positions[v * 3 + 2]!)
    expect(most).toBeGreaterThan(1.4)
    expect(most).toBeLessThan(1.5)
    // No n-gon is left: corners are quads and triangles.
    expect(Math.max(...mesh.faces.map((f) => f.length))).toBeLessThanOrEqual(4)
  })

  it('keeps the mesh when nothing valid is selected', () => {
    const e = cube()
    expect(bevelEdges(e, [], 0.1).mesh).toBe(e)
    expect(bevelEdges(e, [edges(e)[0]!], 0).mesh).toBe(e)
  })
})

describe('knife (connect vertices)', () => {
  it('cuts a quad between two opposite corners', () => {
    const e = cube()
    const quad = e.faces[0]!
    const { mesh, edges: cut } = connectVertices(e, [quad[0]!, quad[2]!])
    expect(mesh.faces).toHaveLength(7)
    expect(cut).toEqual([edgeKey(quad[0]!, quad[2]!)])
    expect(isClosedManifold(mesh)).toBe(true)
  })

  it('ignores vertices already joined by an edge or not sharing a face', () => {
    const e = cube()
    const quad = e.faces[0]!
    expect(connectVertices(e, [quad[0]!, quad[1]!]).edges).toEqual([])
  })
})
