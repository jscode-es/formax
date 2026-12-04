/**
 * Voxel remesh (B9.6) — the functional equivalent of "DynaMesh"/"voxel remesh": rebuilds the
 * surface on a regular grid, giving uniform topology, merging overlapping pieces and removing
 * self-intersections. Also hollowing for 3D printing (a shell of the signed distance field).
 *
 * 1. Inside/outside per grid point by the winding number along +X (non-zero rule, so pieces that
 *    overlap are united instead of cancelling each other out like plain parity would).
 * 2. Unsigned distance only in a narrow band around the triangles (point–triangle distance).
 * 3. Surface extraction with SurfaceNets (one vertex per surface cell, quads across sign changes).
 * Needs a closed mesh for a correct inside (repair first). UVs are not kept: the topology is new.
 * Pure; runs in the compute worker.
 */
import { computeNormals, type MeshData } from '../mesh/mesh-data'

export interface VoxelRemeshOptions {
  /** Grid spacing in scene units (detail size). */
  voxelSize: number
  /** Hollow the solid leaving walls this thick (scene units); 0 = solid. */
  shellThickness?: number
  /** Upper bound on grid points; the voxel size grows to stay under it. */
  maxVoxels?: number
}

export interface VoxelRemeshResult {
  mesh: MeshData
  /** Voxel size actually used (larger than asked when the grid would be too big). */
  voxelSize: number
  grid: [number, number, number]
}

const DEFAULT_MAX_VOXELS = 12_000_000

/** Squared distance from (px, py, pz) to the triangle with vertex offsets a, b, c in `v`. */
function pointTriangleDist2(px: number, py: number, pz: number, buf: ArrayLike<number>, a: number, b: number, c: number): number {
  const ax = buf[a]!, ay = buf[a + 1]!, az = buf[a + 2]!
  const bx = buf[b]!, by = buf[b + 1]!, bz = buf[b + 2]!
  const cx = buf[c]!, cy = buf[c + 1]!, cz = buf[c + 2]!
  const abx = bx - ax, aby = by - ay, abz = bz - az
  const acx = cx - ax, acy = cy - ay, acz = cz - az
  const apx = px - ax, apy = py - ay, apz = pz - az
  const d1 = abx * apx + aby * apy + abz * apz
  const d2 = acx * apx + acy * apy + acz * apz
  const sq = (x: number, y: number, z: number) => x * x + y * y + z * z
  if (d1 <= 0 && d2 <= 0) return sq(apx, apy, apz)
  const bpx = px - bx, bpy = py - by, bpz = pz - bz
  const d3 = abx * bpx + aby * bpy + abz * bpz
  const d4 = acx * bpx + acy * bpy + acz * bpz
  if (d3 >= 0 && d4 <= d3) return sq(bpx, bpy, bpz)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return sq(apx - v * abx, apy - v * aby, apz - v * abz)
  }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz
  const d5 = abx * cpx + aby * cpy + abz * cpz
  const d6 = acx * cpx + acy * cpy + acz * cpz
  if (d6 >= 0 && d5 <= d6) return sq(cpx, cpy, cpz)
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return sq(apx - w * acx, apy - w * acy, apz - w * acz)
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return sq(bpx - w * (cx - bx), bpy - w * (cy - by), bpz - w * (cz - bz))
  }
  const denom = 1 / (va + vb + vc)
  const v = vb * denom
  const w = vc * denom
  return sq(apx - abx * v - acx * w, apy - aby * v - acy * w, apz - abz * v - acz * w)
}

export function voxelRemesh(mesh: MeshData, options: VoxelRemeshOptions, onProgress?: (p: number) => void): VoxelRemeshResult {
  const p = mesh.positions
  const idx = mesh.indices
  const shell = Math.max(0, options.shellThickness ?? 0)
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, p[i + a]!)
      max[a] = Math.max(max[a]!, p[i + a]!)
    }
  }
  if (!idx.length || !Number.isFinite(min[0]!)) return { mesh, voxelSize: options.voxelSize, grid: [0, 0, 0] }

  // Grid with a 2-voxel margin; grow the voxel until the point count fits the budget.
  let h = Math.max(options.voxelSize, 1e-6)
  const limit = options.maxVoxels ?? DEFAULT_MAX_VOXELS
  const dimsFor = (s: number) => [0, 1, 2].map((a) => Math.ceil((max[a]! - min[a]!) / s) + 5) as [number, number, number]
  let dims = dimsFor(h)
  while (dims[0] * dims[1] * dims[2] > limit) {
    h *= 1.15
    dims = dimsFor(h)
  }
  const [nx, ny, nz] = dims
  // An irrational offset keeps grid points off axis-aligned faces: exact zeros make neighbouring
  // cells produce coincident vertices (non-manifold once welded by position).
  const jitter = h * 0.3819660113
  const origin = [min[0]! - 2 * h - jitter, min[1]! - 2 * h - jitter * 0.7, min[2]! - 2 * h - jitter * 0.45]
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i
  const total = nx * ny * nz

  // 1. Inside/outside: crossings of each X row (j, k) with the triangles, sorted → winding.
  const inside = new Uint8Array(total)
  const rows = new Map<number, { x: number; s: number }[]>()
  const tri = new Float64Array(9)
  for (let t = 0; t < idx.length / 3; t++) {
    for (let k = 0; k < 3; k++) tri.set(p.subarray(idx[t * 3 + k]! * 3, idx[t * 3 + k]! * 3 + 3), k * 3)
    const ys = [tri[1]!, tri[4]!, tri[7]!]
    const zs = [tri[2]!, tri[5]!, tri[8]!]
    const j0 = Math.ceil((Math.min(...ys) - origin[1]!) / h)
    const j1 = Math.floor((Math.max(...ys) - origin[1]!) / h)
    const k0 = Math.ceil((Math.min(...zs) - origin[2]!) / h)
    const k1 = Math.floor((Math.max(...zs) - origin[2]!) / h)
    for (let k = k0; k <= k1; k++) {
      // Tiny offsets keep rows off vertices and edges (no double counting).
      const z = origin[2]! + k * h + h * 1.3e-4
      for (let j = j0; j <= j1; j++) {
        const y = origin[1]! + j * h + h * 0.7e-4
        // Barycentric test in the YZ plane, then the X of the crossing.
        const [ay, az, by, bz, cy, cz] = [tri[1]!, tri[2]!, tri[4]!, tri[5]!, tri[7]!, tri[8]!]
        const den = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
        if (Math.abs(den) < 1e-18) continue
        const u = ((y - ay) * (cz - az) - (z - az) * (cy - ay)) / den
        const v = ((by - ay) * (z - az) - (bz - az) * (y - ay)) / den
        if (u < 0 || v < 0 || u + v > 1) continue
        const x = tri[0]! + u * (tri[3]! - tri[0]!) + v * (tri[6]! - tri[0]!)
        // `den` is the normal's X component: negative = the ray enters the solid.
        const crossing = { x, s: den < 0 ? 1 : -1 }
        const key = k * ny + j
        const list = rows.get(key)
        if (list) list.push(crossing)
        else rows.set(key, [crossing])
      }
    }
  }
  for (const [key, xs] of rows) {
    xs.sort((a, b) => a.x - b.x)
    const base = key * nx
    let winding = 0
    for (let c = 0; c + 1 < xs.length; c++) {
      winding += xs[c]!.s
      if (winding === 0) continue
      const i0 = Math.max(0, Math.ceil((xs[c]!.x - origin[0]!) / h))
      const i1 = Math.min(nx - 1, Math.floor((xs[c + 1]!.x - origin[0]!) / h))
      for (let i = i0; i <= i1; i++) inside[base + i] = 1
    }
  }
  onProgress?.(0.25)

  // 2. Unsigned distance where it matters.
  const tris = idx.length / 3
  const dist = shell > 0 ? bandDistances() : surfaceDistances()

  /** Hollowing needs real distances across the whole wall: brute force in a band per triangle. */
  function bandDistances(): Float32Array {
    const band = shell + 2 * h
    const reach = Math.ceil(band / h)
    const out = new Float32Array(total).fill(band)
    for (let t = 0; t < tris; t++) {
      for (let k = 0; k < 3; k++) tri.set(p.subarray(idx[t * 3 + k]! * 3, idx[t * 3 + k]! * 3 + 3), k * 3)
      const lo = [0, 1, 2].map((a) => Math.max(0, Math.floor((Math.min(tri[a]!, tri[a + 3]!, tri[a + 6]!) - origin[a]!) / h) - reach))
      const hi = [0, 1, 2].map((a) => Math.min(dims[a]! - 1, Math.ceil((Math.max(tri[a]!, tri[a + 3]!, tri[a + 6]!) - origin[a]!) / h) + reach))
      for (let k = lo[2]!; k <= hi[2]!; k++)
        for (let j = lo[1]!; j <= hi[1]!; j++)
          for (let i = lo[0]!; i <= hi[0]!; i++) {
            const g = at(i, j, k)
            const d2 = pointTriangleDist2(origin[0]! + i * h, origin[1]! + j * h, origin[2]! + k * h, tri, 0, 3, 6)
            if (d2 < out[g]! * out[g]!) out[g] = Math.sqrt(d2)
          }
      if (onProgress && t % 20000 === 0) onProgress(0.25 + (0.5 * t) / tris)
    }
    return out
  }

  /**
   * Solid remesh: the sign is already exact, and SurfaceNets only reads the corners of cells that
   * straddle the surface. Distances are computed for those points only, against the triangles
   * binned into the voxel cells (CSR), nearest bins first.
   */
  function surfaceDistances(): Float32Array {
    const out = new Float32Array(total).fill(2 * h)
    const boundary = new Uint8Array(total)
    for (let k = 0; k < nz - 1; k++)
      for (let j = 0; j < ny - 1; j++)
        for (let i = 0; i < nx - 1; i++) {
          const first = inside[at(i, j, k)]
          let mixed = false
          for (let c = 1; c < 8 && !mixed; c++) mixed = inside[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))] !== first
          if (!mixed) continue
          for (let c = 0; c < 8; c++) boundary[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))] = 1
        }
    onProgress?.(0.35)

    // Triangles → bins (bin (i,j,k) spans [origin + i·h, origin + (i+1)·h)).
    const binOf = (v: number, a: number) => Math.min(dims[a]! - 1, Math.max(0, Math.floor((v - origin[a]!) / h)))
    const counts = new Uint32Array(total + 1)
    const boxes = new Int32Array(tris * 6)
    for (let t = 0; t < tris; t++) {
      const a = idx[t * 3]! * 3
      const b = idx[t * 3 + 1]! * 3
      const c = idx[t * 3 + 2]! * 3
      for (let ax = 0; ax < 3; ax++) {
        boxes[t * 6 + ax] = binOf(Math.min(p[a + ax]!, p[b + ax]!, p[c + ax]!), ax)
        boxes[t * 6 + 3 + ax] = binOf(Math.max(p[a + ax]!, p[b + ax]!, p[c + ax]!), ax)
      }
      for (let k = boxes[t * 6 + 2]!; k <= boxes[t * 6 + 5]!; k++)
        for (let j = boxes[t * 6 + 1]!; j <= boxes[t * 6 + 4]!; j++)
          for (let i = boxes[t * 6]!; i <= boxes[t * 6 + 3]!; i++) counts[at(i, j, k) + 1]!++
    }
    for (let g = 0; g < total; g++) counts[g + 1]! += counts[g]!
    const list = new Uint32Array(counts[total]!)
    const fill = counts.slice(0, total)
    for (let t = 0; t < tris; t++)
      for (let k = boxes[t * 6 + 2]!; k <= boxes[t * 6 + 5]!; k++)
        for (let j = boxes[t * 6 + 1]!; j <= boxes[t * 6 + 4]!; j++)
          for (let i = boxes[t * 6]!; i <= boxes[t * 6 + 3]!; i++) list[fill[at(i, j, k)]!++] = t
    onProgress?.(0.45)

    const stamp = new Uint32Array(tris)
    let query = 0
    const search = (gi: number, gj: number, gk: number, r: number, best: number): number => {
      const x = origin[0]! + gi * h
      const y = origin[1]! + gj * h
      const z = origin[2]! + gk * h
      query++
      for (let k = Math.max(0, gk - r); k <= Math.min(nz - 1, gk + r - 1); k++)
        for (let j = Math.max(0, gj - r); j <= Math.min(ny - 1, gj + r - 1); j++)
          for (let i = Math.max(0, gi - r); i <= Math.min(nx - 1, gi + r - 1); i++) {
            const g = at(i, j, k)
            for (let q = counts[g]!; q < counts[g + 1]!; q++) {
              const t = list[q]!
              if (stamp[t] === query) continue
              stamp[t] = query
              const d2 = pointTriangleDist2(x, y, z, p, idx[t * 3]! * 3, idx[t * 3 + 1]! * 3, idx[t * 3 + 2]! * 3)
              if (d2 < best) best = d2
            }
          }
      return best
    }
    let done = 0
    for (let g = 0; g < total; g++) {
      if (!boundary[g]) continue
      const i = g % nx
      const j = Math.floor(g / nx) % ny
      const k = Math.floor(g / (nx * ny))
      // Bins i−1..i cover ±h around the point: a hit ≤ h there is the true nearest.
      let best = search(i, j, k, 1, Infinity)
      if (best > h * h) best = search(i, j, k, 2, best)
      out[g] = Math.min(Math.sqrt(best), 2 * h)
      if (onProgress && ++done % 50000 === 0) onProgress(0.45 + 0.3 * (g / total))
    }
    return out
  }

  // Signed field: negative inside. Hollow: keep only a shell of the given thickness.
  const sdf = new Float32Array(total)
  for (let g = 0; g < total; g++) {
    const d = inside[g] ? -dist[g]! : dist[g]!
    const v = shell > 0 ? Math.max(d, -(d + shell)) : d
    // No exact zeros (same reason as the jitter).
    sdf[g] = Math.abs(v) < h * 1e-6 ? h * 1e-6 : v
  }
  onProgress?.(0.8)

  // 3. SurfaceNets.
  const out = surfaceNets(sdf, dims, origin as [number, number, number], h)
  onProgress?.(1)
  return { mesh: { ...out, normals: computeNormals(out) }, voxelSize: h, grid: dims }
}

/**
 * SurfaceNets on a signed distance grid (negative inside; no exact zeros): one vertex per cell
 * the surface crosses, a quad for every grid edge with a sign change. Shared by the voxel remesh
 * and the point cloud reconstruction.
 */
export function surfaceNets(sdf: Float32Array, dims: readonly [number, number, number], origin: readonly [number, number, number], h: number): MeshData {
  const [nx, ny, nz] = dims
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i
  const cellVertex = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1)
  const cell = (i: number, j: number, k: number) => (k * (ny - 1) + j) * (nx - 1) + i
  const positions: number[] = []
  const CORNERS = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ] as const
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const
  const vals = new Float32Array(8)
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let neg = 0
        for (let c = 0; c < 8; c++) {
          const [dx, dy, dz] = CORNERS[c]!
          vals[c] = sdf[at(i + dx, j + dy, k + dz)]!
          if (vals[c]! < 0) neg++
        }
        if (neg === 0 || neg === 8) continue
        let sx = 0
        let sy = 0
        let sz = 0
        let n = 0
        for (const [a, b] of EDGES) {
          const va = vals[a]!
          const vb = vals[b]!
          if (va < 0 === vb < 0) continue
          const t = va / (va - vb)
          const ca = CORNERS[a]!
          const cb = CORNERS[b]!
          sx += ca[0] + t * (cb[0] - ca[0])
          sy += ca[1] + t * (cb[1] - ca[1])
          sz += ca[2] + t * (cb[2] - ca[2])
          n++
        }
        cellVertex[cell(i, j, k)] = positions.length / 3
        positions.push(origin[0]! + (i + sx / n) * h, origin[1]! + (j + sy / n) * h, origin[2]! + (k + sz / n) * h)
      }

  // A quad for every grid edge with a sign change, between the 4 cells around it.
  const indices: number[] = []
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) indices.push(a, c, b, a, d, c)
    else indices.push(a, b, c, a, c, d)
  }
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const s0 = sdf[at(i, j, k)]! < 0
        // +X edge: cells around it vary in j and k.
        if (i < nx - 1 && s0 !== sdf[at(i + 1, j, k)]! < 0)
          quad(cellVertex[cell(i, j - 1, k - 1)]!, cellVertex[cell(i, j, k - 1)]!, cellVertex[cell(i, j, k)]!, cellVertex[cell(i, j - 1, k)]!, !s0)
        if (j < ny - 1 && s0 !== sdf[at(i, j + 1, k)]! < 0)
          quad(cellVertex[cell(i - 1, j, k - 1)]!, cellVertex[cell(i - 1, j, k)]!, cellVertex[cell(i, j, k)]!, cellVertex[cell(i, j, k - 1)]!, !s0)
        if (k < nz - 1 && s0 !== sdf[at(i, j, k + 1)]! < 0)
          quad(cellVertex[cell(i - 1, j - 1, k)]!, cellVertex[cell(i, j - 1, k)]!, cellVertex[cell(i, j, k)]!, cellVertex[cell(i - 1, j, k)]!, !s0)
      }

  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) }
}
