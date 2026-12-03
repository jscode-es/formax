import { describe, expect, it } from 'vitest'
import { createPrimitive } from '@/geometry/primitives'
import { packIslands, smartUnwrap, uvIslands } from '@/geometry/uv/unwrap'
import type { MeshData } from '@/geometry/mesh/mesh-data'

/** UV islands: triangles connected by vertex index or by touching at the same UV point (seam duplicates). */
function layoutIslands(m: MeshData): number[][] {
  const n = m.positions.length / 3
  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x]!)))
  const unite = (a: number, b: number) => (parent[find(a)] = find(b))
  const byUv = new Map<string, number>()
  for (let v = 0; v < n; v++) {
    const k = `${Math.round(m.uvs![v * 2]! * 1e6)},${Math.round(m.uvs![v * 2 + 1]! * 1e6)}`
    const o = byUv.get(k)
    if (o === undefined) byUv.set(k, v)
    else unite(v, o)
  }
  for (let t = 0; t < m.indices.length; t += 3) {
    unite(m.indices[t]!, m.indices[t + 1]!)
    unite(m.indices[t]!, m.indices[t + 2]!)
  }
  const groups = new Map<number, number[]>()
  for (let t = 0; t < m.indices.length / 3; t++) {
    const r = find(m.indices[t * 3]!)
    groups.set(r, [...(groups.get(r) ?? []), t])
  }
  return [...groups.values()]
}

function islandBoxes(m: MeshData) {
  return layoutIslands(m).map((tris) => {
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const v = m.indices[t * 3 + k]!
      minU = Math.min(minU, m.uvs![v * 2]!)
      maxU = Math.max(maxU, m.uvs![v * 2]!)
      minV = Math.min(minV, m.uvs![v * 2 + 1]!)
      maxV = Math.max(maxV, m.uvs![v * 2 + 1]!)
    }
    return { minU, minV, maxU, maxV }
  })
}
const overlaps = (a: ReturnType<typeof islandBoxes>[number], b: typeof a) => a.minU < b.maxU - 1e-6 && b.minU < a.maxU - 1e-6 && a.minV < b.maxV - 1e-6 && b.minV < a.maxV - 1e-6

function checkLayout(m: MeshData) {
  for (const x of m.uvs!) {
    expect(x).toBeGreaterThanOrEqual(-1e-6)
    expect(x).toBeLessThanOrEqual(1 + 1e-6)
  }
  const boxes = islandBoxes(m)
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlaps(boxes[i]!, boxes[j]!)).toBe(false)
  // No degenerate triangles in UV space.
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.indices[t + k]!)
    const area = (m.uvs![b! * 2]! - m.uvs![a! * 2]!) * (m.uvs![c! * 2 + 1]! - m.uvs![a! * 2 + 1]!) - (m.uvs![c! * 2]! - m.uvs![a! * 2]!) * (m.uvs![b! * 2 + 1]! - m.uvs![a! * 2 + 1]!)
    expect(Math.abs(area)).toBeGreaterThan(1e-9)
  }
}

describe('smart UV unwrap', () => {
  it('unwraps a cube into 6 non-overlapping islands', () => {
    const out = smartUnwrap(createPrimitive('cube'))
    expect(uvIslands(out)).toHaveLength(6)
    expect(out.positions.length / 3).toBe(24)
    expect(out.indices.length).toBe(36)
    checkLayout(out)
  })

  it('unwraps curved meshes (sphere, torus) inside the unit square', () => {
    for (const kind of ['sphere', 'torus', 'cylinder'] as const) {
      const out = smartUnwrap(createPrimitive(kind), { margin: 0.005 })
      expect(uvIslands(out).length).toBeGreaterThan(1)
      checkLayout(out)
    }
  })

  it('keeps triangle count and geometry', () => {
    const src = createPrimitive('sphere')
    const out = smartUnwrap(src)
    expect(out.indices.length).toBe(src.indices.length)
    expect(out.normals?.length).toBe(out.positions.length)
  })

  it('reports progress up to 1', () => {
    const seen: number[] = []
    smartUnwrap(createPrimitive('cube'), {}, (p) => seen.push(p))
    expect(seen.at(-1)).toBe(1)
  })
})

describe('pack islands', () => {
  it('separates overlapping islands (cube faces all use the full UV square)', () => {
    const cube = createPrimitive('cube')
    expect(uvIslands(cube).length).toBeGreaterThan(1)
    const out = packIslands(cube)
    expect(out.positions).toBe(cube.positions)
    checkLayout(out)
  })
})
