/**
 * Serializable triangle mesh. Pure data: no Three.js, no DOM.
 * Arrays are treated as immutable — operations return new MeshData.
 */
export interface MeshData {
  /** xyz per vertex. */
  positions: Float32Array
  /** xyz per vertex (optional; computed when missing). */
  normals?: Float32Array
  /** uv per vertex. */
  uvs?: Float32Array
  /** Linear RGB per vertex, 0–1 (vertex painting, B9.5; glTF COLOR_0). */
  colors?: Float32Array
  /** UV seams (B7.1): pairs of vertex indices; each pair is the edge between those positions. */
  seams?: Uint32Array
  /** Polygon group per triangle (sculpt polygroups, B9.4). Ignored when its length is not the triangle count. */
  polygroups?: Uint32Array
  /**
   * Quad faces (B10.2): 1 at triangle t when triangles t and t + 1 are one quad. Ignored when its
   * length is not the triangle count or a pair is not a quad (see geometry/mesh/quads.ts).
   */
  quads?: Uint8Array
  /** 3 indices per triangle. */
  indices: Uint32Array
}

export const vertexCount = (m: MeshData) => m.positions.length / 3
export const triangleCount = (m: MeshData) => m.indices.length / 3

/** Axis-aligned bounding box. */
export function computeBounds(m: MeshData): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  const p = m.positions
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = p[i + a]!
      if (v < min[a]!) min[a] = v
      if (v > max[a]!) max[a] = v
    }
  }
  if (p.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] }
  return { min, max }
}

/** Smooth vertex normals (area-weighted). */
export function computeNormals(m: MeshData): Float32Array {
  const p = m.positions
  const n = new Float32Array(p.length)
  const idx = m.indices
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3
    const abx = p[b]! - p[a]!, aby = p[b + 1]! - p[a + 1]!, abz = p[b + 2]! - p[a + 2]!
    const acx = p[c]! - p[a]!, acy = p[c + 1]! - p[a + 1]!, acz = p[c + 2]! - p[a + 2]!
    const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx
    for (const v of [a, b, c]) {
      n[v] = n[v]! + nx
      n[v + 1] = n[v + 1]! + ny
      n[v + 2] = n[v + 2]! + nz
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const len = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1
    n[i] = n[i]! / len
    n[i + 1] = n[i + 1]! / len
    n[i + 2] = n[i + 2]! / len
  }
  return n
}

/** Returns the mesh with normals guaranteed. */
export function withNormals(m: MeshData): MeshData {
  return m.normals ? m : { ...m, normals: computeNormals(m) }
}
