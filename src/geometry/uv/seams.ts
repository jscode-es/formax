/**
 * UV seams (B7.1/B7.2), pure TS. A seam is an edge where the UV unwrap may cut the surface. They
 * are stored on the mesh as pairs of vertex indices (`MeshData.seams`) but mean the edge between
 * those positions: vertices at the same position (already split by UVs) are the same point.
 */
import type { MeshData } from '../mesh/mesh-data'

/** Welded id per vertex: vertices at the same position (within 1e-5) share one. */
export function weldIds(positions: Float32Array): { ids: Uint32Array; count: number } {
  const map = new Map<string, number>()
  const ids = new Uint32Array(positions.length / 3)
  for (let v = 0; v < ids.length; v++) {
    const k = `${Math.round(positions[v * 3]! * 1e5)},${Math.round(positions[v * 3 + 1]! * 1e5)},${Math.round(positions[v * 3 + 2]! * 1e5)}`
    let w = map.get(k)
    if (w === undefined) map.set(k, (w = map.size))
    ids[v] = w
  }
  return { ids, count: map.size }
}

export const edgeKey = (a: number, b: number) => (a < b ? a * 0x200000 + b : b * 0x200000 + a)

/** Set of welded edge keys that are seams. */
export function seamSet(mesh: MeshData, ids: Uint32Array): Set<number> {
  const out = new Set<number>()
  const s = mesh.seams
  if (!s) return out
  for (let i = 0; i + 1 < s.length; i += 2) {
    const a = ids[s[i]!], b = ids[s[i + 1]!]
    if (a !== undefined && b !== undefined && a !== b) out.add(edgeKey(a, b))
  }
  return out
}

/** Welded adjacency with edge lengths, and one source vertex per welded id. */
function graph(mesh: MeshData, ids: Uint32Array, count: number) {
  const nbrs: Map<number, number>[] = Array.from({ length: count }, () => new Map())
  const rep = new Int32Array(count).fill(-1)
  const p = mesh.positions
  const idx = mesh.indices
  for (let v = 0; v < ids.length; v++) if (rep[ids[v]!] === -1) rep[ids[v]!] = v
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const va = idx[t + k]!, vb = idx[t + ((k + 1) % 3)]!
      const a = ids[va]!, b = ids[vb]!
      if (a === b) continue
      const d = Math.hypot(p[va * 3]! - p[vb * 3]!, p[va * 3 + 1]! - p[vb * 3 + 1]!, p[va * 3 + 2]! - p[vb * 3 + 2]!)
      nbrs[a]!.set(b, d)
      nbrs[b]!.set(a, d)
    }
  }
  return { nbrs, rep }
}

/** Seams with `edges` (vertex index pairs) added or removed. */
export function editSeams(mesh: MeshData, edges: readonly [number, number][], mode: 'add' | 'remove' | 'toggle'): Uint32Array {
  const { ids } = weldIds(mesh.positions)
  const current = new Map<number, [number, number]>()
  const s = mesh.seams ?? new Uint32Array(0)
  for (let i = 0; i + 1 < s.length; i += 2) {
    const a = s[i]!, b = s[i + 1]!
    if (ids[a] !== undefined && ids[b] !== undefined && ids[a] !== ids[b]) current.set(edgeKey(ids[a]!, ids[b]!), [a, b])
  }
  for (const [a, b] of edges) {
    if (ids[a] === ids[b]) continue
    const k = edgeKey(ids[a]!, ids[b]!)
    const has = current.has(k)
    if (mode === 'remove' || (mode === 'toggle' && has)) current.delete(k)
    else if (!has) current.set(k, [a, b])
  }
  return Uint32Array.from([...current.values()].flat())
}

/** Shortest path along mesh edges between two vertices (Dijkstra), as vertex index pairs. */
export function edgePath(mesh: MeshData, from: number, to: number): [number, number][] {
  const { ids, count } = weldIds(mesh.positions)
  const { nbrs, rep } = graph(mesh, ids, count)
  const start = ids[from], goal = ids[to]
  if (start === undefined || goal === undefined || start === goal) return []
  const dist = new Float64Array(count).fill(Infinity)
  const prev = new Int32Array(count).fill(-1)
  dist[start] = 0
  // Binary heap of [distance, node].
  const heap: [number, number][] = [[0, start]]
  const push = (item: [number, number]) => {
    heap.push(item)
    let i = heap.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (heap[parent]![0] <= heap[i]![0]) break
      ;[heap[parent], heap[i]] = [heap[i]!, heap[parent]!]
      i = parent
    }
  }
  const pop = (): [number, number] => {
    const top = heap[0]!
    const last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      let i = 0
      for (;;) {
        const l = i * 2 + 1, r = l + 1
        let m = i
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r
        if (m === i) break
        ;[heap[m], heap[i]] = [heap[i]!, heap[m]!]
        i = m
      }
    }
    return top
  }
  while (heap.length) {
    const [d, u] = pop()
    if (d > dist[u]!) continue
    if (u === goal) break
    for (const [w, len] of nbrs[u]!) {
      const nd = d + len
      if (nd < dist[w]!) {
        dist[w] = nd
        prev[w] = u
        push([nd, w])
      }
    }
  }
  if (prev[goal] === -1) return []
  const out: [number, number][] = []
  for (let cur = goal; cur !== start; cur = prev[cur]!) out.push([rep[prev[cur]!]!, rep[cur]!])
  return out.reverse()
}

/** Seams along the borders of the current UV islands (edges whose two sides use different UV vertices). */
export function seamsFromIslands(mesh: MeshData): Uint32Array {
  const { ids } = weldIds(mesh.positions)
  const idx = mesh.indices
  // Welded edge → the source vertex pairs that use it.
  const uses = new Map<number, string[]>()
  const pairOf = new Map<number, [number, number]>()
  for (let t = 0; t < idx.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const va = idx[t + k]!, vb = idx[t + ((k + 1) % 3)]!
      if (ids[va] === ids[vb]) continue
      const key = edgeKey(ids[va]!, ids[vb]!)
      const sig = va < vb ? `${va}_${vb}` : `${vb}_${va}`
      const list = uses.get(key)
      if (list) list.push(sig)
      else uses.set(key, [sig])
      if (!pairOf.has(key)) pairOf.set(key, [va, vb])
    }
  }
  const out: number[] = []
  for (const [key, sigs] of uses) if (sigs.length === 2 && sigs[0] !== sigs[1]) out.push(...pairOf.get(key)!)
  return Uint32Array.from(out)
}

/** Seam edges as positions (6 floats per edge), for drawing. */
export function seamSegments(mesh: MeshData): Float32Array {
  const s = mesh.seams
  if (!s) return new Float32Array(0)
  const p = mesh.positions
  const out = new Float32Array((s.length / 2) * 6)
  for (let i = 0; i + 1 < s.length; i += 2) {
    out.set(p.subarray(s[i]! * 3, s[i]! * 3 + 3), i * 3)
    out.set(p.subarray(s[i + 1]! * 3, s[i + 1]! * 3 + 3), i * 3 + 3)
  }
  return out
}
