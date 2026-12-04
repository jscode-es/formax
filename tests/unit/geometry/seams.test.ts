import { describe, expect, it } from 'vitest'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { createCube, createPlane, createSphere } from '@/geometry/primitives'
import { composeTRS } from '@/geometry/mesh/transform'
import { lscm } from '@/geometry/uv/lscm'
import { projectFromView } from '@/geometry/uv/project'
import { edgePath, editSeams, seamsFromIslands, seamSegments, weldIds } from '@/geometry/uv/seams'
import { seamUnwrap, smartUnwrap, uvIslands } from '@/geometry/uv/unwrap'

/** Open tube (no caps) of `n` sides and `rings` rows, radius 0.5, height 1, shared vertices. */
function tube(n = 16, rings = 4): MeshData {
  const pos: number[] = []
  const idx: number[] = []
  for (let r = 0; r <= rings; r++) for (let i = 0; i < n; i++) pos.push(0.5 * Math.cos((i / n) * Math.PI * 2), r / rings, 0.5 * Math.sin((i / n) * Math.PI * 2))
  for (let r = 0; r < rings; r++) {
    for (let i = 0; i < n; i++) {
      const a = r * n + i, b = r * n + ((i + 1) % n), c = a + n, d = b + n
      idx.push(a, c, b, b, c, d)
    }
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) }
}

/** Signed uv areas of every triangle: all one sign = no flipped triangles. */
function flips(m: MeshData): number {
  const u = m.uvs!
  let pos = 0, neg = 0
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t]!, m.indices[t + 1]!, m.indices[t + 2]!]
    const s = (u[b * 2]! - u[a * 2]!) * (u[c * 2 + 1]! - u[a * 2 + 1]!) - (u[c * 2]! - u[a * 2]!) * (u[b * 2 + 1]! - u[a * 2 + 1]!)
    if (s > 1e-12) pos++
    else if (s < -1e-12) neg++
  }
  return Math.min(pos, neg)
}

describe('LSCM', () => {
  it('flattens a flat patch without distortion (a similarity of the original)', () => {
    const plane = createPlane(2, 4)
    const n = plane.positions.length / 3
    const uv = lscm(Float64Array.from(plane.positions), plane.indices, [0, n - 1])!
    expect(uv).not.toBeNull()
    // Ratios of distances are kept.
    const d3 = (a: number, b: number) => Math.hypot(plane.positions[a * 3]! - plane.positions[b * 3]!, plane.positions[a * 3 + 1]! - plane.positions[b * 3 + 1]!, plane.positions[a * 3 + 2]! - plane.positions[b * 3 + 2]!)
    const d2 = (a: number, b: number) => Math.hypot(uv[a * 2]! - uv[b * 2]!, uv[a * 2 + 1]! - uv[b * 2 + 1]!)
    const k = d2(0, n - 1) / d3(0, n - 1)
    for (const [a, b] of [[0, 1], [3, 9], [5, 20]] as const) expect(d2(a, b) / d3(a, b)).toBeCloseTo(k, 4)
  })
})

describe('seams', () => {
  it('marks, toggles and finds paths along edges', () => {
    const plane = createPlane(2, 4) // 5 × 5 grid
    const path = edgePath(plane, 0, 4) // along one border row
    expect(path).toHaveLength(4)
    let seams = editSeams(plane, path, 'add')
    expect(seams.length).toBe(8)
    seams = editSeams({ ...plane, seams }, [path[0]!], 'toggle')
    expect(seams.length).toBe(6)
    expect(seamSegments({ ...plane, seams }).length).toBe(18)
  })

  it('opens a tube along one seam into a single flat piece without flipped triangles', () => {
    const t = tube()
    const { ids } = weldIds(t.positions)
    expect(ids.length).toBe(16 * 5)
    const seams = editSeams(t, edgePath(t, 0, 4 * 16), 'add') // vertical line at i = 0
    expect(seams.length).toBe(8)
    const out = seamUnwrap({ ...t, seams })
    expect(out.closedPieces).toBe(0)
    expect(uvIslands(out)).toHaveLength(1)
    expect(out.positions.length / 3).toBe(16 * 5 + 5) // the seam's 5 vertices are split once
    expect(flips(out)).toBe(0)
    for (const v of out.uvs!) expect(v).toBeGreaterThanOrEqual(-1e-6)
    expect(out.seams!.length).toBe(8) // seams kept, re-indexed
  })

  it('falls back to charts for a closed surface and reads seams back from islands', () => {
    const sphere = createSphere(0.5, 16, 8)
    const out = seamUnwrap(sphere)
    expect(out.closedPieces).toBe(1)
    expect(out.uvs!.length).toBe((out.positions.length / 3) * 2)
    const cube = smartUnwrap(createCube())
    const s = seamsFromIslands(cube)
    // Six faces as islands: all 12 edges are borders.
    expect(s.length).toBe(24)
    const again = seamUnwrap({ ...cube, seams: s })
    expect(again.closedPieces).toBe(0)
    expect(uvIslands(again)).toHaveLength(6)
  })
})

describe('project from view', () => {
  it('maps what the camera sees into the UV square, keeping proportions', () => {
    const plane = createPlane(2, 1) // XZ plane 2 × 2
    const identity = composeTRS({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
    // Camera straight above, looking down (−Z of the camera = −Y of the world).
    const cam = composeTRS({ position: [0, 5, 0], rotation: [-Math.PI / 2, 0, 0], scale: [1, 1, 1] })
    const out = projectFromView(plane, identity, cam, true)
    const u = out.uvs!
    for (let i = 0; i < u.length; i++) {
      expect(u[i]).toBeGreaterThanOrEqual(-1e-6)
      expect(u[i]).toBeLessThanOrEqual(1 + 1e-6)
    }
    // A square seen from straight above stays a square filling the UV square.
    const us = [0, 1, 2, 3].map((v) => u[v * 2]!), vs = [0, 1, 2, 3].map((v) => u[v * 2 + 1]!)
    expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(1, 5)
    expect(Math.max(...vs) - Math.min(...vs)).toBeCloseTo(1, 5)
    expect(out.indices).toBe(plane.indices)
  })
})
