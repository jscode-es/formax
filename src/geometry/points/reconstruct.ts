/**
 * Surface reconstruction from a point cloud (B10.4), pure TS. Scans and AI point clouds become a
 * closed mesh:
 * 1. Normals: the scanner's when present; otherwise each point's plane from its neighbours (PCA)
 *    oriented outwards (away from the centroid) and made consistent with its neighbours.
 * 2. Signed distance in a band around the points: distance to the neighbours' tangent planes.
 * 3. Outside = grid points reachable from the grid border without crossing the band; the rest
 *    of the space is inside. Then SurfaceNets.
 * Works best on closed shapes; large holes in a scan leave the result open there.
 */
import { computeNormals, type MeshData } from '../mesh/mesh-data'
import { surfaceNets } from '../remesh/voxel-remesh'
import type { PointCloudData } from './point-cloud'

export interface ReconstructOptions {
  /** Grid spacing (detail size), scene units. 0 = automatic from the point spacing. */
  voxelSize?: number
  maxVoxels?: number
  /** Neighbours used for normals and distances. */
  neighbours?: number
}

export interface ReconstructResult {
  mesh: MeshData
  voxelSize: number
  /** Normals were estimated (the cloud had none). */
  estimatedNormals: boolean
}

/** Uniform grid over the points (CSR) for neighbour queries. */
class PointGrid {
  private readonly cell: number
  private readonly p: Float32Array
  private readonly min: [number, number, number]
  private readonly dims: [number, number, number]
  private readonly start: Uint32Array
  private readonly items: Uint32Array
  private readonly found: { i: number; d2: number }[] = []

  constructor(p: Float32Array, cell: number) {
    this.p = p
    this.cell = cell
    const n = p.length / 3
    const min: [number, number, number] = [Infinity, Infinity, Infinity]
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < p.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a]!, p[i + a]!)
        max[a] = Math.max(max[a]!, p[i + a]!)
      }
    }
    this.min = min
    this.dims = [0, 1, 2].map((a) => Math.max(1, Math.floor((max[a]! - min[a]!) / cell) + 1)) as [number, number, number]
    const cells = this.dims[0] * this.dims[1] * this.dims[2]
    this.start = new Uint32Array(cells + 1)
    const of = new Uint32Array(n)
    for (let i = 0; i < n; i++) {
      const c = this.cellOf(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!)
      of[i] = c
      this.start[c + 1]!++
    }
    for (let c = 0; c < cells; c++) this.start[c + 1]! += this.start[c]!
    this.items = new Uint32Array(n)
    const fill = this.start.slice(0, cells)
    for (let i = 0; i < n; i++) this.items[fill[of[i]!]!++] = i
  }

  private axis(v: number, a: number): number {
    return Math.min(this.dims[a]! - 1, Math.max(0, Math.floor((v - this.min[a]!) / this.cell)))
  }

  private cellOf(x: number, y: number, z: number): number {
    return this.axis(x, 0) + this.dims[0] * (this.axis(y, 1) + this.dims[1] * this.axis(z, 2))
  }

  /** Up to `k` nearest points in the cells around (x, y, z), nearest first. */
  nearest(x: number, y: number, z: number, k: number, rings = 1): { i: number; d2: number }[] {
    const cx = Math.floor((x - this.min[0]) / this.cell), cy = Math.floor((y - this.min[1]) / this.cell), cz = Math.floor((z - this.min[2]) / this.cell)
    const found = this.found
    found.length = 0
    for (let dz = -rings; dz <= rings; dz++) {
      const kz = cz + dz
      if (kz < 0 || kz >= this.dims[2]) continue
      for (let dy = -rings; dy <= rings; dy++) {
        const ky = cy + dy
        if (ky < 0 || ky >= this.dims[1]) continue
        for (let dx = -rings; dx <= rings; dx++) {
          const kx = cx + dx
          if (kx < 0 || kx >= this.dims[0]) continue
          const c = kx + this.dims[0] * (ky + this.dims[1] * kz)
          for (let q = this.start[c]!; q < this.start[c + 1]!; q++) {
            const i = this.items[q]!
            const ex = this.p[i * 3]! - x, ey = this.p[i * 3 + 1]! - y, ez = this.p[i * 3 + 2]! - z
            const d2 = ex * ex + ey * ey + ez * ez
            // Keep only the k nearest, sorted (insertion: k is small).
            if (found.length === k && d2 >= found[k - 1]!.d2) continue
            let at = found.length < k ? found.length : k - 1
            if (found.length < k) found.push({ i, d2 })
            while (at > 0 && found[at - 1]!.d2 > d2) {
              found[at] = found[at - 1]!
              at--
            }
            found[at] = { i, d2 }
          }
        }
      }
    }
    return found.slice()
  }
}

/** Eigenvector of the smallest eigenvalue of a symmetric 3×3 matrix (Jacobi rotations). */
function smallestEigenvector(m: number[]): [number, number, number] {
  const a = [[m[0]!, m[1]!, m[2]!], [m[1]!, m[3]!, m[4]!], [m[2]!, m[4]!, m[5]!]]
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let sweep = 0; sweep < 12; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      if (Math.abs(a[p]![q]!) < 1e-15) continue
      const theta = (a[q]![q]! - a[p]![p]!) / (2 * a[p]![q]!)
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
      const c = 1 / Math.sqrt(t * t + 1), s = t * c
      for (let k = 0; k < 3; k++) {
        const akp = a[k]![p]!, akq = a[k]![q]!
        a[k]![p] = c * akp - s * akq
        a[k]![q] = s * akp + c * akq
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p]![k]!, aqk = a[q]![k]!
        a[p]![k] = c * apk - s * aqk
        a[q]![k] = s * apk + c * aqk
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k]![p]!, vkq = v[k]![q]!
        v[k]![p] = c * vkp - s * vkq
        v[k]![q] = s * vkp + c * vkq
      }
    }
  }
  let best = 0
  for (let i = 1; i < 3; i++) if (a[i]![i]! < a[best]![best]!) best = i
  return [v[0]![best]!, v[1]![best]!, v[2]![best]!]
}

/** Normals from neighbours, oriented outwards and consistent. */
export function estimateNormals(p: Float32Array, grid: PointGrid, k: number): Float32Array {
  const n = p.length / 3
  const out = new Float32Array(n * 3)
  let cx = 0, cy = 0, cz = 0
  for (let i = 0; i < n; i++) {
    cx += p[i * 3]!
    cy += p[i * 3 + 1]!
    cz += p[i * 3 + 2]!
  }
  cx /= n || 1
  cy /= n || 1
  cz /= n || 1
  const nbrs: number[][] = []
  for (let i = 0; i < n; i++) {
    const x = p[i * 3]!, y = p[i * 3 + 1]!, z = p[i * 3 + 2]!
    const near = grid.nearest(x, y, z, k)
    nbrs.push(near.map((q) => q.i))
    let mx = 0, my = 0, mz = 0
    for (const q of near) {
      mx += p[q.i * 3]!
      my += p[q.i * 3 + 1]!
      mz += p[q.i * 3 + 2]!
    }
    const c = near.length || 1
    mx /= c
    my /= c
    mz /= c
    const cov = [0, 0, 0, 0, 0, 0] // xx xy xz yy yz zz
    for (const q of near) {
      const dx = p[q.i * 3]! - mx, dy = p[q.i * 3 + 1]! - my, dz = p[q.i * 3 + 2]! - mz
      cov[0]! += dx * dx
      cov[1]! += dx * dy
      cov[2]! += dx * dz
      cov[3]! += dy * dy
      cov[4]! += dy * dz
      cov[5]! += dz * dz
    }
    let nv = near.length >= 3 ? smallestEigenvector(cov) : ([x - cx, y - cy, z - cz] as [number, number, number])
    const l = Math.hypot(nv[0], nv[1], nv[2]) || 1
    nv = [nv[0] / l, nv[1] / l, nv[2] / l]
    // Outwards: away from the centroid.
    if (nv[0] * (x - cx) + nv[1] * (y - cy) + nv[2] * (z - cz) < 0) nv = [-nv[0], -nv[1], -nv[2]]
    out.set(nv, i * 3)
  }
  // Consistency: flip a normal that disagrees with most of its neighbours (a few passes).
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      let agree = 0, disagree = 0
      for (const j of nbrs[i]!) {
        if (j === i) continue
        const d = out[i * 3]! * out[j * 3]! + out[i * 3 + 1]! * out[j * 3 + 1]! + out[i * 3 + 2]! * out[j * 3 + 2]!
        if (d >= 0) agree++
        else disagree++
      }
      if (disagree > agree * 1.5) for (let a = 0; a < 3; a++) out[i * 3 + a] = -out[i * 3 + a]!
    }
  }
  return out
}

export function reconstructSurface(cloud: PointCloudData, options: ReconstructOptions = {}, onProgress?: (f: number) => void): ReconstructResult {
  const p = cloud.positions
  const n = p.length / 3
  const empty = { mesh: { positions: new Float32Array(0), indices: new Uint32Array(0) }, voxelSize: 0, estimatedNormals: false }
  if (n < 8) return empty
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, p[i + a]!)
      max[a] = Math.max(max[a]!, p[i + a]!)
    }
  }
  const diag = Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) || 1
  // Average spacing ≈ surface area / n for a closed blob ≈ (diag²) / n; voxel ≈ 2 × spacing.
  const spacing = diag / Math.sqrt(n)
  let h = options.voxelSize && options.voxelSize > 0 ? options.voxelSize : Math.max(spacing * 1.5, diag / 300)
  const k = Math.max(4, options.neighbours ?? 10)
  const grid = new PointGrid(p, Math.max(h, spacing) * 1.5)
  const estimated = !cloud.normals || cloud.normals.length !== p.length
  const normals = estimated ? estimateNormals(p, grid, k) : cloud.normals!
  onProgress?.(0.3)

  const limit = options.maxVoxels ?? 8_000_000
  const dimsFor = (s: number) => [0, 1, 2].map((a) => Math.ceil((max[a]! - min[a]!) / s) + 7) as [number, number, number]
  let dims = dimsFor(h)
  while (dims[0] * dims[1] * dims[2] > limit) {
    h *= 1.15
    dims = dimsFor(h)
  }
  const [nx, ny, nz] = dims
  const jitter = h * 0.3819660113
  const origin: [number, number, number] = [min[0]! - 3 * h - jitter, min[1]! - 3 * h - jitter * 0.7, min[2]! - 3 * h - jitter * 0.45]
  const total = nx * ny * nz
  const at = (i: number, j: number, kk: number) => (kk * ny + j) * nx + i
  // Band: grid points within 2 voxels of a point get a signed distance.
  const band = 2 * h
  const inBand = new Uint8Array(total)
  const sdf = new Float32Array(total)
  const reach = 2
  const qgrid = new PointGrid(p, band)
  for (let i = 0; i < n; i++) {
    const gi = Math.round((p[i * 3]! - origin[0]) / h), gj = Math.round((p[i * 3 + 1]! - origin[1]) / h), gk = Math.round((p[i * 3 + 2]! - origin[2]) / h)
    for (let kk = gk - reach; kk <= gk + reach; kk++)
      for (let j = gj - reach; j <= gj + reach; j++)
        for (let ii = gi - reach; ii <= gi + reach; ii++) {
          if (ii < 0 || j < 0 || kk < 0 || ii >= nx || j >= ny || kk >= nz) continue
          const g = at(ii, j, kk)
          if (inBand[g]) continue
          inBand[g] = 1
          const x = origin[0] + ii * h, y = origin[1] + j * h, z = origin[2] + kk * h
          // Distance to the tangent planes of the nearest points, weighted by closeness.
          const near = qgrid.nearest(x, y, z, 4)
          let sum = 0, wsum = 0
          for (const q of near) {
            const w = 1 / (q.d2 + h * h * 0.01)
            const d = (x - p[q.i * 3]!) * normals[q.i * 3]! + (y - p[q.i * 3 + 1]!) * normals[q.i * 3 + 1]! + (z - p[q.i * 3 + 2]!) * normals[q.i * 3 + 2]!
            sum += d * w
            wsum += w
          }
          sdf[g] = wsum > 0 ? sum / wsum : band
        }
    if (onProgress && i % 4096 === 0) onProgress(0.3 + (0.4 * i) / n)
  }
  // Outside: flood from the grid border through points that are not in the band.
  const outside = new Uint8Array(total)
  const queue: number[] = []
  for (let kk = 0; kk < nz; kk++)
    for (let j = 0; j < ny; j++)
      for (let ii = 0; ii < nx; ii++) {
        if (ii && j && kk && ii < nx - 1 && j < ny - 1 && kk < nz - 1) continue
        const g = at(ii, j, kk)
        if (!inBand[g] && !outside[g]) {
          outside[g] = 1
          queue.push(g)
        }
      }
  while (queue.length) {
    const g = queue.pop()!
    const ii = g % nx, j = Math.floor(g / nx) % ny, kk = Math.floor(g / (nx * ny))
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
      const a = ii + dx, b = j + dy, c = kk + dz
      if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue
      const q = at(a, b, c)
      if (outside[q] || inBand[q]) continue
      outside[q] = 1
      queue.push(q)
    }
  }
  onProgress?.(0.8)
  for (let g = 0; g < total; g++) {
    if (!inBand[g]) sdf[g] = outside[g] ? band : -band
    if (Math.abs(sdf[g]!) < h * 1e-6) sdf[g] = h * 1e-6
  }
  const raw = dropSpecks(surfaceNets(sdf, dims, origin, h))
  onProgress?.(1)
  return { mesh: { ...raw, normals: computeNormals(raw) }, voxelSize: h, estimatedNormals: estimated }
}

/**
 * Removes tiny closed pieces (bubbles from noisy distances inside the band): components with
 * fewer than 2 % of the largest one's vertices (and under 64 vertices).
 */
export function dropSpecks(mesh: MeshData): MeshData {
  const n = mesh.positions.length / 3
  const idx = mesh.indices
  const parent = Int32Array.from({ length: n }, (_, i) => i)
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]!]!
    return x
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(idx[t]!)
    parent[find(idx[t + 1]!)] = a
    parent[find(idx[t + 2]!)] = find(idx[t]!)
  }
  const size = new Map<number, number>()
  for (let v = 0; v < n; v++) size.set(find(v), (size.get(find(v)) ?? 0) + 1)
  const largest = Math.max(0, ...size.values())
  const keep = (v: number) => {
    const c = size.get(find(v))!
    return c >= 64 || c >= largest * 0.02
  }
  const remap = new Int32Array(n).fill(-1)
  const pos: number[] = []
  const out: number[] = []
  for (let t = 0; t < idx.length; t += 3) {
    if (!keep(idx[t]!)) continue
    for (let k = 0; k < 3; k++) {
      const v = idx[t + k]!
      if (remap[v] === -1) {
        remap[v] = pos.length / 3
        pos.push(mesh.positions[v * 3]!, mesh.positions[v * 3 + 1]!, mesh.positions[v * 3 + 2]!)
      }
      out.push(remap[v]!)
    }
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(out) }
}
