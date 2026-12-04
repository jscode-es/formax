/**
 * 3D printing checks (B14.1) on a mesh in world space, Y up, scene units (metres):
 * - overhangs: downward faces steeper than the printer can bridge (need supports);
 * - thin walls: rays shot inwards from sampled faces that hit the other side too soon.
 * Pure; runs in the compute worker.
 */
import type { MeshData } from '../mesh/mesh-data'

export interface PrintCheckOptions {
  /** Minimum printable wall thickness, scene units. */
  minThickness: number
  /** Max overhang angle measured from vertical (45° is the usual FDM limit). */
  overhangAngle: number
  /** Faces sampled for the thickness test (more = slower, finer). */
  samples?: number
}

export interface PrintReport {
  overhangTriangles: number
  /** Fraction of the surface area that needs support. */
  overhangRatio: number
  sampled: number
  thinSamples: number
  thinRatio: number
  /** Thinnest wall measured (scene units), null when none was found under 4× the minimum. */
  thinnest: number | null
  /** Lowest point (to sit the part on the plate). */
  minY: number
}

/** Uniform hash grid of triangles by bounding box, for short ray queries. */
class TriangleGrid {
  private readonly cells = new Map<number, number[]>()
  private readonly p: Float32Array
  private readonly idx: Uint32Array
  readonly cell: number

  constructor(p: Float32Array, idx: Uint32Array, cell: number) {
    this.p = p
    this.idx = idx
    this.cell = cell
    for (let t = 0; t < idx.length / 3; t++) {
      const b = this.triBox(t)
      for (let z = b[2]!; z <= b[5]!; z++) for (let y = b[1]!; y <= b[4]!; y++) for (let x = b[0]!; x <= b[3]!; x++) this.push(this.key(x, y, z), t)
    }
  }

  private key(x: number, y: number, z: number): number {
    return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0
  }

  private push(k: number, t: number): void {
    const list = this.cells.get(k)
    if (list) list.push(t)
    else this.cells.set(k, [t])
  }

  private triBox(t: number): number[] {
    const c = this.cell
    const out = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (let k = 0; k < 3; k++) {
      const v = this.idx[t * 3 + k]! * 3
      for (let a = 0; a < 3; a++) {
        const q = Math.floor(this.p[v + a]! / c)
        out[a] = Math.min(out[a]!, q)
        out[a + 3] = Math.max(out[a + 3]!, q)
      }
    }
    return out
  }

  /** Nearest hit along origin + t·dir for 0 < t ≤ maxT, ignoring triangle `skip`. */
  raycast(o: number[], d: number[], maxT: number, skip: number, stamp: Uint32Array, id: number): number | null {
    const c = this.cell
    const end = [o[0]! + d[0]! * maxT, o[1]! + d[1]! * maxT, o[2]! + d[2]! * maxT]
    const lo = [0, 1, 2].map((a) => Math.floor(Math.min(o[a]!, end[a]!) / c))
    const hi = [0, 1, 2].map((a) => Math.floor(Math.max(o[a]!, end[a]!) / c))
    let best: number | null = null
    for (let z = lo[2]!; z <= hi[2]!; z++)
      for (let y = lo[1]!; y <= hi[1]!; y++)
        for (let x = lo[0]!; x <= hi[0]!; x++) {
          const list = this.cells.get(this.key(x, y, z))
          if (!list) continue
          for (const t of list) {
            if (t === skip || stamp[t] === id) continue
            stamp[t] = id
            const hit = intersect(this.p, this.idx, t, o, d)
            if (hit !== null && hit > 1e-7 && hit <= maxT && (best === null || hit < best)) best = hit
          }
        }
    return best
  }
}

/** Möller–Trumbore; returns t or null. */
function intersect(p: Float32Array, idx: Uint32Array, t: number, o: number[], d: number[]): number | null {
  const a = idx[t * 3]! * 3
  const b = idx[t * 3 + 1]! * 3
  const c = idx[t * 3 + 2]! * 3
  const e1 = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!]
  const e2 = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!]
  const h = [d[1]! * e2[2]! - d[2]! * e2[1]!, d[2]! * e2[0]! - d[0]! * e2[2]!, d[0]! * e2[1]! - d[1]! * e2[0]!]
  const det = e1[0]! * h[0]! + e1[1]! * h[1]! + e1[2]! * h[2]!
  if (Math.abs(det) < 1e-14) return null
  const inv = 1 / det
  const s = [o[0]! - p[a]!, o[1]! - p[a + 1]!, o[2]! - p[a + 2]!]
  const u = inv * (s[0]! * h[0]! + s[1]! * h[1]! + s[2]! * h[2]!)
  if (u < 0 || u > 1) return null
  const q = [s[1]! * e1[2]! - s[2]! * e1[1]!, s[2]! * e1[0]! - s[0]! * e1[2]!, s[0]! * e1[1]! - s[1]! * e1[0]!]
  const v = inv * (d[0]! * q[0]! + d[1]! * q[1]! + d[2]! * q[2]!)
  if (v < 0 || u + v > 1) return null
  return inv * (e2[0]! * q[0]! + e2[1]! * q[1]! + e2[2]! * q[2]!)
}

export function printChecks(mesh: MeshData, options: PrintCheckOptions, onProgress?: (p: number) => void): PrintReport {
  const p = mesh.positions
  const idx = mesh.indices
  const tris = idx.length / 3
  let minY = Infinity
  for (let i = 1; i < p.length; i += 3) minY = Math.min(minY, p[i]!)

  // Face normals and areas.
  const normals = new Float32Array(tris * 3)
  const areas = new Float32Array(tris)
  let total = 0
  let overhangArea = 0
  let overhangTriangles = 0
  // A face needs support when it faces down more than (90° − limit) from vertical walls.
  const limit = -Math.sin((options.overhangAngle * Math.PI) / 180)
  const plate = minY + Math.max(options.minThickness, 1e-4)
  for (let t = 0; t < tris; t++) {
    const a = idx[t * 3]! * 3
    const b = idx[t * 3 + 1]! * 3
    const c = idx[t * 3 + 2]! * 3
    const ux = p[b]! - p[a]!
    const uy = p[b + 1]! - p[a + 1]!
    const uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!
    const vy = p[c + 1]! - p[a + 1]!
    const vz = p[c + 2]! - p[a + 2]!
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz)
    const area = len / 2
    areas[t] = area
    total += area
    if (len < 1e-14) continue
    normals[t * 3] = nx / len
    normals[t * 3 + 1] = ny / len
    normals[t * 3 + 2] = nz / len
    // Faces resting on the plate do not need support.
    const onPlate = Math.max(p[a + 1]!, p[b + 1]!, p[c + 1]!) <= plate
    if (normals[t * 3 + 1]! < limit && !onPlate) {
      overhangTriangles++
      overhangArea += area
    }
  }

  // Thickness: rays from sampled face centres along the inward normal.
  const samples = Math.min(tris, options.samples ?? 20000)
  const reach = options.minThickness * 4
  let thin = 0
  let thinnest: number | null = null
  if (samples > 0 && options.minThickness > 0) {
    let edge = 0
    for (let t = 0; t < Math.min(tris, 2000); t++) edge += Math.sqrt(areas[t]! * 2)
    edge /= Math.min(tris, 2000)
    const grid = new TriangleGrid(p, idx, Math.max(reach, edge * 2, 1e-6))
    const stamp = new Uint32Array(tris)
    const step = tris / samples
    for (let s = 0; s < samples; s++) {
      const t = Math.floor(s * step)
      if (areas[t]! < 1e-14) continue
      const a = idx[t * 3]! * 3
      const b = idx[t * 3 + 1]! * 3
      const c = idx[t * 3 + 2]! * 3
      const o = [(p[a]! + p[b]! + p[c]!) / 3, (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3, (p[a + 2]! + p[b + 2]! + p[c + 2]!) / 3]
      const d = [-normals[t * 3]!, -normals[t * 3 + 1]!, -normals[t * 3 + 2]!]
      const hit = grid.raycast(o, d, reach, t, stamp, s + 1)
      if (hit !== null) {
        if (thinnest === null || hit < thinnest) thinnest = hit
        if (hit < options.minThickness) thin++
      }
      if (onProgress && s % 2000 === 0) onProgress(s / samples)
    }
  }

  return {
    overhangTriangles,
    overhangRatio: total > 0 ? overhangArea / total : 0,
    sampled: samples,
    thinSamples: thin,
    thinRatio: samples ? thin / samples : 0,
    thinnest,
    minY: Number.isFinite(minY) ? minY : 0,
  }
}
