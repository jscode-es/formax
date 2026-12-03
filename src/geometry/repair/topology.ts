/**
 * Position-welded topology of a MeshData, without changing the mesh: UV/normal seams split
 * vertices in the buffers, but for "is it closed / manifold" they are the same point.
 */
import type { MeshData } from '../mesh/mesh-data'

export interface Topology {
  /** Source vertex → welded vertex id. */
  weld: Uint32Array
  weldedCount: number
  /** Undirected edge key (a < b, welded ids) → triangles using it. */
  edges: Map<number, number[]>
}

/** Welds vertices whose positions are within `tolerance` (quantized grid; exact by default). */
export function weldPositions(positions: Float32Array, tolerance = 0): { weld: Uint32Array; count: number } {
  const n = positions.length / 3
  const weld = new Uint32Array(n)
  const map = new Map<string, number>()
  const q = tolerance > 0 ? 1 / tolerance : 0
  let count = 0
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3]!
    const y = positions[i * 3 + 1]!
    const z = positions[i * 3 + 2]!
    const key = q ? `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}` : `${x},${y},${z}`
    let w = map.get(key)
    if (w === undefined) {
      w = count++
      map.set(key, w)
    }
    weld[i] = w
  }
  return { weld, count }
}

export const edgeKey = (a: number, b: number, count: number) => (a < b ? a * count + b : b * count + a)

export function buildTopology(mesh: MeshData, tolerance = 0): Topology {
  const { weld, count } = weldPositions(mesh.positions, tolerance)
  const edges = new Map<number, number[]>()
  const idx = mesh.indices
  for (let t = 0; t < idx.length / 3; t++) {
    for (let k = 0; k < 3; k++) {
      const a = weld[idx[t * 3 + k]!]!
      const b = weld[idx[t * 3 + ((k + 1) % 3)]!]!
      if (a === b) continue
      const key = edgeKey(a, b, count)
      const list = edges.get(key)
      if (list) list.push(t)
      else edges.set(key, [t])
    }
  }
  return { weld, weldedCount: count, edges }
}
