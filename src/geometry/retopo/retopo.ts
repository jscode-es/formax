/**
 * Manual retopology (B10.3), pure TS: building a clean low-poly mesh on top of a detailed one.
 * Faces are added from clicked corners (an existing vertex or a new point on the reference),
 * oriented like the reference surface; relaxing evens the new mesh out and keeps it glued to
 * the reference (closest point, plus a small offset so it does not z-fight).
 */
import type { MeshData } from '../mesh/mesh-data'
import { TriangleBVH } from '../spatial/bvh'

export type V3 = [number, number, number]

/** A clicked corner: an existing retopo vertex, or a new point. */
export type Corner = { vertex: number } | { position: V3 }

export interface SurfaceHit {
  point: V3
  normal: V3
}

/** Closest point of the reference surface to `p` (within `maxDist`), with its face normal. */
export class ReferenceSurface {
  readonly bvh: TriangleBVH
  private readonly scratch: number[] = []

  constructor(positions: Float32Array, indices: Uint32Array) {
    this.bvh = new TriangleBVH(positions, indices)
  }

  closest(p: V3, maxDist: number): SurfaceHit | null {
    const pos = this.bvh.positions, idx = this.bvh.indices
    let best: SurfaceHit | null = null
    let bestD = Infinity
    // Grow the search sphere until something is found (cheap for points near the surface).
    for (let r = maxDist / 64; r <= maxDist * 1.0001; r *= 4) {
      const tris = this.bvh.trianglesNearSphere(p[0], p[1], p[2], r, this.scratch)
      for (const t of tris) {
        const a: V3 = [pos[idx[t * 3]! * 3]!, pos[idx[t * 3]! * 3 + 1]!, pos[idx[t * 3]! * 3 + 2]!]
        const b: V3 = [pos[idx[t * 3 + 1]! * 3]!, pos[idx[t * 3 + 1]! * 3 + 1]!, pos[idx[t * 3 + 1]! * 3 + 2]!]
        const c: V3 = [pos[idx[t * 3 + 2]! * 3]!, pos[idx[t * 3 + 2]! * 3 + 1]!, pos[idx[t * 3 + 2]! * 3 + 2]!]
        const q = closestOnTriangle(p, a, b, c)
        const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
        if (d < bestD) {
          bestD = d
          best = { point: q, normal: triNormal(a, b, c) }
        }
      }
      if (best && bestD <= r) break
    }
    return best && bestD <= maxDist ? best : null
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

function triNormal(a: V3, b: V3, c: V3): V3 {
  const n = cross(sub(b, a), sub(c, a))
  const l = Math.hypot(n[0], n[1], n[2]) || 1
  return [n[0] / l, n[1] / l, n[2] / l]
}

/** Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTriangle(p: V3, a: V3, b: V3, c: V3): V3 {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a)
  const d1 = dot(ab, ap), d2 = dot(ac, ap)
  if (d1 <= 0 && d2 <= 0) return a
  const bp = sub(p, b)
  const d3 = dot(ab, bp), d4 = dot(ac, bp)
  if (d3 >= 0 && d4 <= d3) return b
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]
  }
  const cp = sub(p, c)
  const d5 = dot(ab, cp), d6 = dot(ac, cp)
  if (d6 >= 0 && d5 <= d6) return c
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]
  }
  const denom = 1 / (va + vb + vc)
  const v = vb * denom, w = vc * denom
  return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]
}

/**
 * Adds a triangle or quad from 3–4 corners (a quad becomes two triangles split along its
 * shorter diagonal). The face is wound so its normal points like `up` (the reference surface).
 * Returns the new mesh, or null when the corners repeat a vertex.
 */
export function addFace(mesh: MeshData | null, corners: readonly Corner[], up: V3): MeshData | null {
  if (corners.length < 3 || corners.length > 4) return null
  const positions = mesh ? Array.from(mesh.positions) : []
  const indices = mesh ? Array.from(mesh.indices) : []
  const ids = corners.map((c) => {
    if ('vertex' in c) return c.vertex
    positions.push(...c.position)
    return positions.length / 3 - 1
  })
  if (new Set(ids).size !== ids.length) return null
  const P = (i: number): V3 => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]
  let order = ids
  // Wind like the reference: flip when the face normal points against `up`.
  const n = cross(sub(P(order[1]!), P(order[0]!)), sub(P(order[2]!), P(order[0]!)))
  if (dot(n, up) < 0) order = [...order].reverse()
  if (order.length === 3) indices.push(order[0]!, order[1]!, order[2]!)
  else {
    const [a, b, c, d] = order as [number, number, number, number]
    const ac = Math.hypot(...sub(P(a), P(c))), bd = Math.hypot(...sub(P(b), P(d)))
    if (ac <= bd) indices.push(a, b, c, a, c, d)
    else indices.push(a, b, d, b, c, d)
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }
}

/** Vertices on an open border (edge used by one triangle) — relaxing keeps them in place. */
export function borderVertices(mesh: MeshData): Set<number> {
  const count = new Map<string, number>()
  const idx = mesh.indices
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = idx[t + k]!, b = idx[t + ((k + 1) % 3)]!
      const key = a < b ? `${a}_${b}` : `${b}_${a}`
      count.set(key, (count.get(key) ?? 0) + 1)
    }
  }
  const out = new Set<number>()
  for (const [key, c] of count) if (c === 1) for (const v of key.split('_')) out.add(Number(v))
  return out
}

/**
 * Relaxes the retopo mesh: Laplacian smoothing of the inner vertices (`iterations` passes,
 * `strength` 0–1), then every vertex is put back on the reference with `offset` along its normal.
 * `only` limits it to some vertices (a brush); borders stay unless `moveBorders`.
 */
export function relax(mesh: MeshData, ref: ReferenceSurface, opts: { iterations?: number; strength?: number; offset?: number; maxDist: number; only?: Set<number>; moveBorders?: boolean }): MeshData {
  const n = mesh.positions.length / 3
  const nbrs: Set<number>[] = Array.from({ length: n }, () => new Set())
  const idx = mesh.indices
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = idx[t + k]!, b = idx[t + ((k + 1) % 3)]!
      nbrs[a]!.add(b)
      nbrs[b]!.add(a)
    }
  }
  const fixed = opts.moveBorders ? new Set<number>() : borderVertices(mesh)
  let p = Float32Array.from(mesh.positions)
  const k = Math.min(1, Math.max(0, opts.strength ?? 0.5))
  for (let it = 0; it < (opts.iterations ?? 3); it++) {
    const next = Float32Array.from(p)
    for (let v = 0; v < n; v++) {
      if (fixed.has(v) || (opts.only && !opts.only.has(v)) || !nbrs[v]!.size) continue
      let x = 0, y = 0, z = 0
      for (const u of nbrs[v]!) {
        x += p[u * 3]!
        y += p[u * 3 + 1]!
        z += p[u * 3 + 2]!
      }
      const s = 1 / nbrs[v]!.size
      next[v * 3] = p[v * 3]! + (x * s - p[v * 3]!) * k
      next[v * 3 + 1] = p[v * 3 + 1]! + (y * s - p[v * 3 + 1]!) * k
      next[v * 3 + 2] = p[v * 3 + 2]! + (z * s - p[v * 3 + 2]!) * k
    }
    p = next
  }
  // Normals are recomputed by the viewport (the stored ones would be stale).
  const { normals: _stale, ...rest } = mesh
  return { ...rest, positions: projectOnto(p, ref, opts.offset ?? 0, opts.maxDist, opts.only) }
}

/** Every vertex (or `only` some) moved onto the reference surface, `offset` above it. */
export function projectOnto(positions: Float32Array, ref: ReferenceSurface, offset: number, maxDist: number, only?: Set<number>): Float32Array {
  const out = Float32Array.from(positions)
  for (let v = 0; v < out.length / 3; v++) {
    if (only && !only.has(v)) continue
    const h = ref.closest([out[v * 3]!, out[v * 3 + 1]!, out[v * 3 + 2]!], maxDist)
    if (!h) continue
    out[v * 3] = h.point[0] + h.normal[0] * offset
    out[v * 3 + 1] = h.point[1] + h.normal[1] * offset
    out[v * 3 + 2] = h.point[2] + h.normal[2] * offset
  }
  return out
}

/** Index of a vertex within `tol` of `p`, or -1. */
export function vertexNear(positions: Float32Array, p: V3, tol: number): number {
  let best = -1, bestD = tol
  for (let v = 0; v < positions.length / 3; v++) {
    const d = Math.hypot(positions[v * 3]! - p[0], positions[v * 3 + 1]! - p[1], positions[v * 3 + 2]! - p[2])
    if (d <= bestD) {
      bestD = d
      best = v
    }
  }
  return best
}

/**
 * The mirror image across X = 0 of a face's corners (symmetric retopology): existing vertices map
 * to the vertex at the mirrored position when there is one. Null when the face lies on the plane.
 */
export function mirrorCorners(mesh: MeshData | null, corners: readonly Corner[], tol: number): Corner[] | null {
  const pos = (c: Corner): V3 => ('vertex' in c ? [mesh!.positions[c.vertex * 3]!, mesh!.positions[c.vertex * 3 + 1]!, mesh!.positions[c.vertex * 3 + 2]!] : c.position)
  const pts = corners.map(pos)
  if (pts.every((p) => Math.abs(p[0]) <= tol)) return null
  return pts.map((p) => {
    const m: V3 = [Math.abs(p[0]) <= tol ? p[0] : -p[0], p[1], p[2]]
    const v = mesh ? vertexNear(mesh.positions, m, tol) : -1
    return v >= 0 ? { vertex: v } : { position: m }
  })
}

/** Open-border edges (used by one triangle), in the winding of that triangle. */
export function borderEdges(mesh: Pick<MeshData, 'indices'>): [number, number][] {
  const count = new Map<string, [number, number, number]>()
  const idx = mesh.indices
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = idx[t + k]!, b = idx[t + ((k + 1) % 3)]!
      const key = a < b ? `${a}_${b}` : `${b}_${a}`
      const e = count.get(key)
      if (e) e[2]++
      else count.set(key, [a, b, 1])
    }
  }
  const out: [number, number][] = []
  for (const [a, b, c] of count.values()) if (c === 1) out.push([a, b])
  return out
}

/**
 * Quad strip (B10.3): the corners of a new quad grown from edge (a, b) moved by `delta`, the new
 * corners glued on the reference with `offset`. A new corner that lands near an existing vertex
 * (a quarter of the edge length) reuses it, so strips can close a loop or meet another strip.
 * Returns the corners and the surface normal to wind the face by, or null for a degenerate edge.
 */
export function stripCorners(mesh: MeshData, a: number, b: number, delta: V3, ref: ReferenceSurface, offset: number, maxDist: number): { corners: Corner[]; up: V3 } | null {
  const p = mesh.positions
  const P = (i: number): V3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!]
  const pa = P(a), pb = P(b)
  const len = Math.hypot(...sub(pb, pa))
  if (!(len > 0) || !(Math.hypot(...delta) > len * 0.05)) return null
  const up: V3 = [0, 0, 0]
  const place = (q: V3, avoid: number[]): Corner => {
    const moved: V3 = [q[0] + delta[0], q[1] + delta[1], q[2] + delta[2]]
    const hit = ref.closest(moved, maxDist)
    const pos: V3 = hit ? [hit.point[0] + hit.normal[0] * offset, hit.point[1] + hit.normal[1] * offset, hit.point[2] + hit.normal[2] * offset] : moved
    if (hit) for (let k = 0; k < 3; k++) up[k] = up[k]! + hit.normal[k]!
    const near = vertexNear(p, pos, len * 0.25)
    return near >= 0 && !avoid.includes(near) ? { vertex: near } : { position: pos }
  }
  const nb = place(pb, [a, b])
  const na = place(pa, [a, b, 'vertex' in nb ? nb.vertex : -1])
  for (const q of [pa, pb]) {
    const hit = ref.closest(q, maxDist)
    if (hit) for (let k = 0; k < 3; k++) up[k] = up[k]! + hit.normal[k]!
  }
  return { corners: [{ vertex: a }, { vertex: b }, nb, na], up }
}
