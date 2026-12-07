import { describe, expect, it } from 'vitest'
import { fromMeshData, type EditMesh } from '@/geometry/edit/edit-mesh'
import { knifeCut } from '@/geometry/edit/knife'
import { createPrimitive } from '@/geometry/primitives'

const cube = () => fromMeshData(createPrimitive('cube'))
/** Looking down -Z with no perspective: NDC xy = model xy. */
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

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

describe('knifeCut', () => {
  it('splits the front face of a cube along a horizontal line', () => {
    const e = cube()
    const { mesh, edges } = knifeCut(e, IDENTITY, [[-1, 0.1], [1, 0.1]])
    expect(edges).toHaveLength(1)
    expect(mesh.faces).toHaveLength(7)
    expect(mesh.positions.length / 3).toBe(10)
    expect(isClosedManifold(mesh)).toBe(true)
    // New vertices sit on the line, on the front (+Z) side.
    const added = [8, 9].map((v) => mesh.positions.slice(v * 3, v * 3 + 3))
    for (const [, y, z] of added) {
      expect(y).toBeCloseTo(0.1)
      expect(z).toBeCloseTo(0.5)
    }
  })

  it('follows a polyline across two faces', () => {
    // Tilt the view so the top face is visible too: rotate 45° about X.
    const c = Math.SQRT1_2
    const m = [1, 0, 0, 0, 0, c, -c, 0, 0, c, c, 0, 0, 0, 0, 1]
    const { mesh, edges } = knifeCut(cube(), m, [[0.1, -1], [0.1, 1]])
    expect(edges.length).toBeGreaterThanOrEqual(2)
    expect(isClosedManifold(mesh)).toBe(true)
  })

  it('leaves faces hidden behind the mesh alone when the view is given', () => {
    // A smaller cube right behind a cube along -Z: on screen the line crosses both front faces.
    const a = cube()
    const b = cube()
    const n = a.positions.length / 3
    const both: EditMesh = {
      positions: [...a.positions, ...b.positions.map((v, i) => (i % 3 === 2 ? v - 3 : v * 0.5))],
      faces: [...a.faces, ...b.faces.map((f) => f.map((v) => v + n))],
      faceUvs: [...a.faceUvs, ...b.faceUvs],
    }
    // Without the view, the hidden cube is cut too.
    expect(knifeCut(both, IDENTITY, [[-1, 0.1], [1, 0.1]]).mesh.positions.length / 3).toBe(2 * n + 4)
    const seen = knifeCut(both, IDENTITY, [[-1, 0.1], [1, 0.1]], { dir: [0, 0, -1] })
    expect(seen.edges).toHaveLength(1)
    expect(seen.mesh.positions.length / 3).toBe(2 * n + 2)
    expect(isClosedManifold(seen.mesh)).toBe(true)
  })

  it('does nothing when the line crosses fewer than two edges', () => {
    const e = cube()
    expect(knifeCut(e, IDENTITY, [[2, 2], [3, 3]]).mesh).toBe(e)
    expect(knifeCut(e, IDENTITY, [[0, 0]]).mesh).toBe(e)
  })
})
