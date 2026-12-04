/**
 * Surface comparison (B10.4), pure TS: how far an optimized mesh (decimated, remeshed,
 * retopologized) strays from the original. Distances are from each vertex of one mesh to the
 * closest point of the other surface, both ways; the largest is the Hausdorff distance.
 */
import type { MeshData } from '../mesh/mesh-data'
import { ReferenceSurface } from '../retopo/retopo'

export interface CompareStats {
  /** Largest distance either way (Hausdorff). */
  hausdorff: number
  /** Mean and RMS of the optimized mesh's vertices to the original. */
  mean: number
  rms: number
  /** 95th percentile of the optimized mesh's vertices to the original. */
  p95: number
  /** Size of the original (bounding box diagonal), to read the numbers relative to it. */
  size: number
}

export interface CompareResult {
  /** Per vertex of `optimized`: distance to the original surface. */
  distances: Float32Array
  stats: CompareStats
}

function diagonal(p: Float32Array): number {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a]!, p[i + a]!)
      hi[a] = Math.max(hi[a]!, p[i + a]!)
    }
  }
  return isFinite(lo[0]!) ? Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) : 0
}

/** Distance of every vertex of `points` to `surface` (search limited to `maxDist`, else maxDist). */
export function distancesTo(points: Float32Array, surface: ReferenceSurface, maxDist: number, onProgress?: (f: number) => void): Float32Array {
  const n = points.length / 3
  const out = new Float32Array(n)
  for (let v = 0; v < n; v++) {
    const p: [number, number, number] = [points[v * 3]!, points[v * 3 + 1]!, points[v * 3 + 2]!]
    const h = surface.closest(p, maxDist)
    out[v] = h ? Math.hypot(h.point[0] - p[0], h.point[1] - p[1], h.point[2] - p[2]) : maxDist
    if (onProgress && v % 2048 === 0) onProgress(v / n)
  }
  return out
}

/** Both meshes in the same space (world). */
export function compareMeshes(original: MeshData, optimized: MeshData, onProgress?: (f: number) => void): CompareResult {
  const size = diagonal(original.positions) || 1
  const maxDist = size
  const toOriginal = distancesTo(optimized.positions, new ReferenceSurface(original.positions, original.indices), maxDist, (f) => onProgress?.(f * 0.5))
  const toOptimized = distancesTo(original.positions, new ReferenceSurface(optimized.positions, optimized.indices), maxDist, (f) => onProgress?.(0.5 + f * 0.5))
  let sum = 0, sq = 0, max = 0
  for (const d of toOriginal) {
    sum += d
    sq += d * d
    if (d > max) max = d
  }
  for (const d of toOptimized) if (d > max) max = d
  const sorted = Float32Array.from(toOriginal).sort()
  const n = toOriginal.length || 1
  onProgress?.(1)
  return {
    distances: toOriginal,
    stats: { hausdorff: max, mean: sum / n, rms: Math.sqrt(sq / n), p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0, size },
  }
}
