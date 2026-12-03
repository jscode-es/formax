/**
 * Polygon reduction and LOD chains (B10.1, ADR 0010) with meshoptimizer (MIT, WASM). Pure: no
 * DOM, no Three; runs in the compute worker. UV seams are kept (the simplifier treats vertices
 * that share a position as a seam, and the UVs are an attribute it preserves).
 */
import { MeshoptSimplifier } from 'meshoptimizer'
import { computeNormals, type MeshData } from '../mesh/mesh-data'

export interface DecimateOptions {
  /** Target triangle count (wins over `ratio` when set). */
  targetTriangles?: number
  /** Fraction of triangles to keep, 0..1. */
  ratio?: number
  /** Keep UVs as a weighted attribute (stops the simplifier from smearing textures). */
  preserveUv?: boolean
  /** Do not move open borders (holes, cut-outs). */
  lockBorder?: boolean
}

export interface DecimateResult {
  mesh: MeshData
  /** Relative geometric error reported by the simplifier (fraction of the mesh size). */
  error: number
}

export const simplifierReady = (): Promise<void> => MeshoptSimplifier.ready

function targetCount(mesh: MeshData, options: DecimateOptions): number {
  const tris = mesh.indices.length / 3
  const target = options.targetTriangles ?? Math.round(tris * (options.ratio ?? 0.5))
  return Math.max(1, Math.min(tris, Math.floor(target))) * 3
}

/** Keeps only the vertices referenced by `indices`, in first-use order. */
function compact(mesh: MeshData, indices: Uint32Array): MeshData {
  const remap = new Int32Array(mesh.positions.length / 3).fill(-1)
  let count = 0
  const outIdx = new Uint32Array(indices.length)
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i]!
    if (remap[v] === -1) remap[v] = count++
    outIdx[i] = remap[v]!
  }
  const positions = new Float32Array(count * 3)
  const uvs = mesh.uvs ? new Float32Array(count * 2) : undefined
  for (let v = 0; v < remap.length; v++) {
    const n = remap[v]!
    if (n < 0) continue
    positions[n * 3] = mesh.positions[v * 3]!
    positions[n * 3 + 1] = mesh.positions[v * 3 + 1]!
    positions[n * 3 + 2] = mesh.positions[v * 3 + 2]!
    if (uvs && mesh.uvs) {
      uvs[n * 2] = mesh.uvs[v * 2]!
      uvs[n * 2 + 1] = mesh.uvs[v * 2 + 1]!
    }
  }
  const out: MeshData = { positions, indices: outIdx, ...(uvs ? { uvs } : {}) }
  return { ...out, normals: computeNormals(out) }
}

/** Reduces the mesh. Call (and await) `simplifierReady()` once before. */
export function decimate(mesh: MeshData, options: DecimateOptions): DecimateResult {
  const target = targetCount(mesh, options)
  if (target >= mesh.indices.length) return { mesh, error: 0 }
  const flags: ('LockBorder' | 'Prune')[] = ['Prune']
  if (options.lockBorder) flags.push('LockBorder')
  // The target count drives the result: allow any error up to the whole mesh size.
  const maxError = 1
  const [indices, error] =
    options.preserveUv !== false && mesh.uvs
      ? MeshoptSimplifier.simplifyWithAttributes(mesh.indices, mesh.positions, 3, mesh.uvs, 2, [0.5, 0.5], null, target, maxError, flags)
      : MeshoptSimplifier.simplify(mesh.indices, mesh.positions, 3, target, maxError, flags)
  return { mesh: compact(mesh, indices), error }
}

/** LOD chain: each level keeps `step` of the previous one's triangles (LOD0 is the input). */
export function generateLods(mesh: MeshData, levels: number, step = 0.5, options: Omit<DecimateOptions, 'ratio' | 'targetTriangles'> = {}): DecimateResult[] {
  const out: DecimateResult[] = []
  let current = mesh
  for (let i = 0; i < levels; i++) {
    // Each level simplifies the previous one: cheaper, and the levels stay consistent.
    const next = decimate(current, { ...options, ratio: step })
    if (next.mesh.indices.length >= current.indices.length) break
    out.push(next)
    current = next.mesh
  }
  return out
}
