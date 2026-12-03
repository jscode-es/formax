import { computeBounds, computeNormals, type MeshData } from './mesh-data'

/** Pure mesh operations. Each returns a new MeshData. `onProgress` gets 0..1. */
export type Progress = (p: number) => void

/** Smooth shading: weld by position first so normals are shared across seams. */
export function smoothNormals(mesh: MeshData): MeshData {
  return { ...mesh, normals: computeNormals(mesh) }
}

/** Flat shading: every triangle gets its own vertices and face normal. */
export function flatNormals(mesh: MeshData, onProgress?: Progress): MeshData {
  const tri = mesh.indices.length / 3
  const positions = new Float32Array(tri * 9)
  const normals = new Float32Array(tri * 9)
  const uvs = mesh.uvs ? new Float32Array(tri * 6) : undefined
  const p = mesh.positions
  for (let t = 0; t < tri; t++) {
    const ids = [mesh.indices[t * 3]!, mesh.indices[t * 3 + 1]!, mesh.indices[t * 3 + 2]!]
    const [a, b, c] = ids.map((i) => i * 3) as [number, number, number]
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len
    ny /= len
    nz /= len
    for (let k = 0; k < 3; k++) {
      const src = ids[k]! * 3
      const dst = (t * 3 + k) * 3
      positions[dst] = p[src]!
      positions[dst + 1] = p[src + 1]!
      positions[dst + 2] = p[src + 2]!
      normals[dst] = nx
      normals[dst + 1] = ny
      normals[dst + 2] = nz
      if (uvs && mesh.uvs) {
        uvs[(t * 3 + k) * 2] = mesh.uvs[ids[k]! * 2]!
        uvs[(t * 3 + k) * 2 + 1] = mesh.uvs[ids[k]! * 2 + 1]!
      }
    }
    if (onProgress && t % 20000 === 0) onProgress(t / tri)
  }
  return { positions, normals, ...(uvs ? { uvs } : {}), indices: Uint32Array.from({ length: tri * 3 }, (_, i) => i) }
}

/**
 * Merges vertices closer than `distance` (spatial hash). UVs/normals of the kept
 * vertex are used. Degenerate triangles are removed.
 */
export function mergeByDistance(mesh: MeshData, distance = 1e-4, onProgress?: Progress): { mesh: MeshData; removed: number } {
  const p = mesh.positions
  const count = p.length / 3
  const cell = Math.max(distance, 1e-9)
  const grid = new Map<string, number[]>()
  const remap = new Uint32Array(count)
  const kept: number[] = []
  const d2 = distance * distance

  for (let i = 0; i < count; i++) {
    const x = p[i * 3]!, y = p[i * 3 + 1]!, z = p[i * 3 + 2]!
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell)
    let found = -1
    search: for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          for (const k of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
            const j = kept[k]!
            const ex = p[j * 3]! - x, ey = p[j * 3 + 1]! - y, ez = p[j * 3 + 2]! - z
            if (ex * ex + ey * ey + ez * ez <= d2) {
              found = k
              break search
            }
          }
        }
    if (found < 0) {
      found = kept.length
      kept.push(i)
      const key = `${cx},${cy},${cz}`
      const bucket = grid.get(key)
      if (bucket) bucket.push(found)
      else grid.set(key, [found])
    }
    remap[i] = found
    if (onProgress && i % 50000 === 0) onProgress((i / count) * 0.9)
  }

  const pick = (src: Float32Array | undefined, size: number) => {
    if (!src) return undefined
    const out = new Float32Array(kept.length * size)
    kept.forEach((j, k) => {
      for (let s = 0; s < size; s++) out[k * size + s] = src[j * size + s]!
    })
    return out
  }

  const indices: number[] = []
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = remap[mesh.indices[t]!]!, b = remap[mesh.indices[t + 1]!]!, c = remap[mesh.indices[t + 2]!]!
    if (a !== b && b !== c && a !== c) indices.push(a, b, c)
  }

  const normals = pick(mesh.normals, 3)
  const uvs = pick(mesh.uvs, 2)
  const result: MeshData = {
    positions: pick(p, 3)!,
    ...(normals ? { normals } : {}),
    ...(uvs ? { uvs } : {}),
    indices: Uint32Array.from(indices),
  }
  onProgress?.(1)
  return { mesh: result, removed: count - kept.length }
}

/**
 * Uniformly scales and moves `mesh` so its bounding box matches `target` (centre and
 * largest dimension). Used when an external tool (e.g. AI texturing) returns a
 * normalised copy of a mesh. Rotation is not changed.
 */
export function fitToBounds(mesh: MeshData, target: { min: [number, number, number]; max: [number, number, number] }): MeshData {
  const src = computeBounds(mesh)
  const size = (b: typeof src) => Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])
  const sSrc = size(src)
  const sDst = size(target)
  if (!(sSrc > 0) || !(sDst > 0)) return mesh
  const k = sDst / sSrc
  const c = (b: typeof src, a: number) => (b.min[a]! + b.max[a]!) / 2
  const positions = new Float32Array(mesh.positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) positions[i + a] = (mesh.positions[i + a]! - c(src, a)) * k + c(target, a)
  }
  // Uniform scale keeps normal directions.
  return { ...mesh, positions }
}
