import { describe, expect, it } from 'vitest'
import { autoSmoothNormals, straightenPlanes } from '@/geometry/mesh/hard-surface'
import { createSphere } from '@/geometry/primitives'
import type { MeshData } from '@/geometry/mesh/mesh-data'

/** Unit cube with each face as an n×n welded grid, faces bulged a little (like a generated box). */
function lumpyCube(n = 8, bulge = 0.01): MeshData {
  const pos: number[] = []
  const idx: number[] = []
  const key = new Map<string, number>()
  const vert = (x: number, y: number, z: number) => {
    const k = `${x.toFixed(5)},${y.toFixed(5)},${z.toFixed(5)}`
    let id = key.get(k)
    if (id === undefined) {
      id = pos.length / 3
      key.set(k, id)
      // Bulge outward along the dominant axis, more in the middle of each face.
      const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z)
      const s = 1 + bulge * Math.sin(Math.PI * (ax < 0.5 ? x + 0.5 : 0.5)) * Math.sin(Math.PI * (ay < 0.5 ? y + 0.5 : 0.5)) * Math.sin(Math.PI * (az < 0.5 ? z + 0.5 : 0.5))
      pos.push(x * (ax >= 0.5 ? s : 1), y * (ay >= 0.5 ? s : 1), z * (az >= 0.5 ? s : 1))
    }
    return id
  }
  const faces: [number, number, number][] = [[0, 1, 2], [1, 2, 0], [2, 0, 1]]
  for (const [a, b, c] of faces)
    for (const side of [-0.5, 0.5]) {
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const at = (u: number, v: number) => {
            const p = [0, 0, 0]
            p[a] = side
            p[b] = -0.5 + u / n
            p[c] = -0.5 + v / n
            return vert(p[0]!, p[1]!, p[2]!)
          }
          const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
          idx.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!)
        }
    }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) }
}

describe('hard surface', () => {
  it('flattens the faces of a lumpy box and keeps its corners', () => {
    const before = lumpyCube()
    const maxOff = (m: MeshData) => {
      let worst = 0
      for (let v = 0; v < m.positions.length / 3; v++) {
        const c = [Math.abs(m.positions[v * 3]!), Math.abs(m.positions[v * 3 + 1]!), Math.abs(m.positions[v * 3 + 2]!)]
        worst = Math.max(worst, Math.max(...c) - 0.5)
      }
      return worst
    }
    expect(maxOff(before)).toBeGreaterThan(0.004)
    const { mesh, planes } = straightenPlanes(before, { planeAngle: 15 })
    expect(planes).toBe(6)
    expect(maxOff(mesh)).toBeLessThan(0.003)
  })
  it('rebuilds rounded edges between flat faces', () => {
    // Box with rounded edges: pull every vertex toward a smaller inner box by a rounded profile.
    const box = lumpyCube(16, 0)
    const r = 0.08
    const p = box.positions
    for (let v = 0; v < p.length / 3; v++) {
      const q = [p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!]
      const inner = q.map((c) => Math.max(-0.5 + r, Math.min(0.5 - r, c)))
      const d = q.map((c, i) => c - inner[i]!)
      const len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1
      for (let i = 0; i < 3; i++) p[v * 3 + i] = inner[i]! + (d[i]! / len) * r
    }
    const corner = (m: MeshData) => {
      let best = 0
      for (let v = 0; v < m.positions.length / 3; v++) best = Math.max(best, Math.min(m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!))
      return best
    }
    expect(corner(box)).toBeLessThan(0.48)
    const { mesh, planes, moved } = straightenPlanes(box, { maxMove: 0.06 })
    expect(planes).toBe(6)
    expect(moved).toBeGreaterThan(0)
    expect(corner(mesh)).toBeGreaterThan(0.49)
  })
  it('leaves a sphere almost untouched', () => {
    const sphere = createSphere(0.5, 32, 16)
    const { mesh } = straightenPlanes(sphere)
    let worst = 0
    for (let i = 0; i < mesh.positions.length; i++) worst = Math.max(worst, Math.abs(mesh.positions[i]! - sphere.positions[i]!))
    expect(worst).toBeLessThan(0.03 * Math.sqrt(3) + 1e-6)
  })
  it('splits normals across sharp edges only', () => {
    const cube = lumpyCube(2, 0)
    const out = autoSmoothNormals(cube, 30)
    // Each of the 8 corners becomes 3 vertices and each edge vertex 2: more vertices, all normals axis-aligned.
    expect(out.positions.length).toBeGreaterThan(cube.positions.length)
    for (let v = 0; v < out.normals!.length / 3; v++) {
      const n = [Math.abs(out.normals![v * 3]!), Math.abs(out.normals![v * 3 + 1]!), Math.abs(out.normals![v * 3 + 2]!)]
      expect(Math.max(...n)).toBeCloseTo(1, 5)
    }
  })
})
