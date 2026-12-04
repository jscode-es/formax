/**
 * UV island editing (B7.2). An island is a group of triangles connected through shared vertices
 * (UV seams split vertices, so islands are the connected pieces of the UV layout). Pure.
 */
import type { MeshData } from '../mesh/mesh-data'

export interface IslandInfo {
  tris: number[]
  /** Unique vertex indices of the island (their UVs move together). */
  verts: Uint32Array
  bounds: { min: [number, number]; max: [number, number] }
}

export function islandInfo(mesh: MeshData, groups: number[][]): IslandInfo[] {
  const uv = mesh.uvs
  const idx = mesh.indices
  const seen = new Int32Array(mesh.positions.length / 3).fill(-1)
  return groups.map((tris, g) => {
    const verts: number[] = []
    const min: [number, number] = [Infinity, Infinity]
    const max: [number, number] = [-Infinity, -Infinity]
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const v = idx[t * 3 + k]!
        if (seen[v] === g) continue
        seen[v] = g
        verts.push(v)
        if (uv) {
          const u = uv[v * 2]!
          const w = uv[v * 2 + 1]!
          min[0] = Math.min(min[0], u)
          min[1] = Math.min(min[1], w)
          max[0] = Math.max(max[0], u)
          max[1] = Math.max(max[1], w)
        }
      }
    }
    return { tris, verts: Uint32Array.from(verts), bounds: { min, max } }
  })
}

export type IslandOp =
  | { kind: 'translate'; du: number; dv: number }
  | { kind: 'rotate'; angle: number }
  | { kind: 'scale'; factor: number }
  | { kind: 'flip'; axis: 'u' | 'v' }

/** Applies the operation to the selected islands (rotate/scale/flip about their common centre). */
export function transformIslands(uvs: Float32Array, islands: IslandInfo[], selected: readonly number[], op: IslandOp): Float32Array {
  const out = uvs.slice()
  const chosen = selected.map((i) => islands[i]).filter((x): x is IslandInfo => !!x)
  if (!chosen.length) return out
  const min = [Infinity, Infinity]
  const max = [-Infinity, -Infinity]
  for (const is of chosen) {
    min[0] = Math.min(min[0]!, is.bounds.min[0])
    min[1] = Math.min(min[1]!, is.bounds.min[1])
    max[0] = Math.max(max[0]!, is.bounds.max[0])
    max[1] = Math.max(max[1]!, is.bounds.max[1])
  }
  const cu = (min[0]! + max[0]!) / 2
  const cv = (min[1]! + max[1]!) / 2
  const cos = op.kind === 'rotate' ? Math.cos(op.angle) : 1
  const sin = op.kind === 'rotate' ? Math.sin(op.angle) : 0
  for (const is of chosen) {
    for (let i = 0; i < is.verts.length; i++) {
      const v = is.verts[i]! * 2
      const u = uvs[v]!
      const w = uvs[v + 1]!
      switch (op.kind) {
        case 'translate':
          out[v] = u + op.du
          out[v + 1] = w + op.dv
          break
        case 'rotate':
          out[v] = cu + (u - cu) * cos - (w - cv) * sin
          out[v + 1] = cv + (u - cu) * sin + (w - cv) * cos
          break
        case 'scale':
          out[v] = cu + (u - cu) * op.factor
          out[v + 1] = cv + (w - cv) * op.factor
          break
        case 'flip':
          if (op.axis === 'u') out[v] = 2 * cu - u
          else out[v + 1] = 2 * cv - w
          break
      }
    }
  }
  return out
}

/** Fraction of the 0..1 square covered by UV triangles (overlaps count twice: >1 means overlap). */
export function uvCoverage(mesh: MeshData): number {
  const uv = mesh.uvs
  if (!uv) return 0
  const idx = mesh.indices
  let area = 0
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 2
    const b = idx[t + 1]! * 2
    const c = idx[t + 2]! * 2
    area += Math.abs((uv[b]! - uv[a]!) * (uv[c + 1]! - uv[a + 1]!) - (uv[c]! - uv[a]!) * (uv[b + 1]! - uv[a + 1]!)) / 2
  }
  return area
}
