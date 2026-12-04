/**
 * Adaptive refinement for sculpting (B9.7, "dyntopo lite"): after a stroke, the triangles around
 * the touched vertices whose edges are longer than `maxEdge` are split at edge midpoints until
 * they are short enough. Neighbouring triangles that share a split edge are split too (1→2 or
 * 1→3), so the surface never cracks. Pure TS, typed arrays in and out.
 *
 * Unlike Blender's dynamic topology it runs once per stroke, not per dab, and it only adds
 * detail (no edge collapse): enough to sculpt fine detail where it is needed without
 * subdividing the whole model.
 */

export interface RefineInput {
  positions: Float32Array
  indices: Uint32Array
  /** Optional per-vertex data interpolated at midpoints (stride per vertex). */
  attributes?: { data: Float32Array; stride: number }[]
  /** 1 for vertices touched by the stroke. */
  region: Uint8Array
}

export interface RefineResult {
  positions: Float32Array
  indices: Uint32Array
  attributes: Float32Array[]
  /** Triangles split in total (0 = nothing changed). */
  splits: number
}

export interface RefineOptions {
  maxEdge: number
  /** Passes of splitting (each halves the edges at most). */
  maxPasses?: number
  /** Stop growing past this many triangles. */
  maxTriangles?: number
}

/** Growable typed buffers. */
class F32 {
  data: Float32Array
  length: number
  constructor(init: Float32Array) {
    this.data = new Float32Array(Math.max(16, init.length * 1.5) | 0)
    this.data.set(init)
    this.length = init.length
  }
  push(...v: number[]): void {
    if (this.length + v.length > this.data.length) {
      const next = new Float32Array(Math.max(this.data.length * 2, this.length + v.length))
      next.set(this.data.subarray(0, this.length))
      this.data = next
    }
    for (const x of v) this.data[this.length++] = x
  }
}
class U32 {
  data: Uint32Array
  length: number
  constructor(init: Uint32Array) {
    this.data = new Uint32Array(Math.max(16, init.length * 1.5) | 0)
    this.data.set(init)
    this.length = init.length
  }
  ensure(n: number): void {
    if (n <= this.data.length) return
    const next = new Uint32Array(Math.max(this.data.length * 2, n))
    next.set(this.data.subarray(0, this.length))
    this.data = next
  }
}

export function refineRegion(input: RefineInput, opts: RefineOptions): RefineResult {
  const maxPasses = opts.maxPasses ?? 4
  const maxTriangles = opts.maxTriangles ?? 4_000_000
  const max2 = opts.maxEdge * opts.maxEdge
  const pos = new F32(input.positions)
  const idx = new U32(input.indices)
  const attrs = (input.attributes ?? []).map((a) => ({ buf: new F32(a.data), stride: a.stride }))
  const vertexCount = () => pos.length / 3

  // Vertex → triangles, only for the vertices we look at (built lazily from one CSR pass).
  const n0 = input.positions.length / 3
  const counts = new Uint32Array(n0 + 1)
  for (let i = 0; i < input.indices.length; i++) counts[input.indices[i]! + 1]!++
  for (let v = 0; v < n0; v++) counts[v + 1]! += counts[v]!
  const list = new Uint32Array(input.indices.length)
  const fill = counts.slice(0, n0)
  for (let t = 0; t < input.indices.length / 3; t++) for (let k = 0; k < 3; k++) list[fill[input.indices[t * 3 + k]!]!++] = t
  const extra = new Map<number, Set<number>>()
  const trisOf = (v: number): Set<number> => {
    let s = extra.get(v)
    if (!s) {
      s = new Set<number>()
      if (v < n0) for (let k = counts[v]!; k < counts[v + 1]!; k++) s.add(list[k]!)
      extra.set(v, s)
    }
    return s
  }

  // Triangles in the refined area: those touching the stroke.
  let active = new Set<number>()
  for (let t = 0; t < input.indices.length / 3; t++) {
    const a = input.indices[t * 3]!, b = input.indices[t * 3 + 1]!, c = input.indices[t * 3 + 2]!
    if (input.region[a] || input.region[b] || input.region[c]) active.add(t)
  }

  const len2 = (a: number, b: number) => {
    const p = pos.data
    const dx = p[a * 3]! - p[b * 3]!, dy = p[a * 3 + 1]! - p[b * 3 + 1]!, dz = p[a * 3 + 2]! - p[b * 3 + 2]!
    return dx * dx + dy * dy + dz * dz
  }
  // Numeric edge keys (min · 2²⁶ + max): exact while vertex ids stay below 67 M.
  const K = 67_108_864
  const key = (a: number, b: number) => (a < b ? a * K + b : b * K + a)
  let splits = 0

  for (let pass = 0; pass < maxPasses && active.size; pass++) {
    // 1. Edges to split: long edges of active triangles.
    const mid = new Map<number, number>()
    for (const t of active) {
      for (let k = 0; k < 3; k++) {
        const a = idx.data[t * 3 + k]!, b = idx.data[t * 3 + ((k + 1) % 3)]!
        if (len2(a, b) > max2) {
          const kk = key(a, b)
          if (mid.has(kk)) continue
          const m = vertexCount()
          pos.push((pos.data[a * 3]! + pos.data[b * 3]!) / 2, (pos.data[a * 3 + 1]! + pos.data[b * 3 + 1]!) / 2, (pos.data[a * 3 + 2]! + pos.data[b * 3 + 2]!) / 2)
          for (const { buf, stride } of attrs) {
            const vals: number[] = []
            for (let s = 0; s < stride; s++) vals.push((buf.data[a * stride + s]! + buf.data[b * stride + s]!) / 2)
            buf.push(...vals)
          }
          mid.set(kk, m)
        }
      }
    }
    if (!mid.size) break
    if (idx.length / 3 + mid.size * 3 > maxTriangles) break

    // 2. Every triangle with a split edge (active or a neighbour) is re-triangulated.
    const touched = new Set<number>()
    for (const kk of mid.keys()) {
      const a = Math.floor(kk / K), b = kk - a * K
      const tb = trisOf(b)
      for (const t of trisOf(a)) if (tb.has(t)) touched.add(t)
    }
    const nextActive = new Set<number>()
    for (const t of touched) {
      const v = [idx.data[t * 3]!, idx.data[t * 3 + 1]!, idx.data[t * 3 + 2]!] as const
      const m = [0, 1, 2].map((k) => mid.get(key(v[k]!, v[(k + 1) % 3]!)) ?? -1)
      const count = m.filter((x) => x >= 0).length
      if (!count) continue
      const wasActive = active.has(t)
      let out: number[][]
      if (count === 3) {
        out = [[v[0], m[0]!, m[2]!], [m[0]!, v[1], m[1]!], [m[2]!, m[1]!, v[2]], [m[0]!, m[1]!, m[2]!]]
      } else {
        // Rotate so the first split edge starts the triangle: (a b c), m_ab split.
        let r = m.findIndex((x) => x >= 0)
        if (count === 2 && m[(r + 2) % 3]! >= 0 && m[(r + 1) % 3]! < 0) r = (r + 2) % 3
        const a = v[r]!, b = v[(r + 1) % 3]!, c = v[(r + 2) % 3]!
        const mab = m[r]!, mbc = m[(r + 1) % 3]!
        if (count === 1) out = [[a, mab, c], [mab, b, c]]
        else out = [[a, mab, c], [mab, b, mbc], [mab, mbc, c]]
      }
      // Detach the old triangle from its vertices.
      for (const x of v) trisOf(x).delete(t)
      for (let k = 0; k < out.length; k++) {
        let id = t
        if (k > 0) {
          id = idx.length / 3
          idx.ensure(idx.length + 3)
          idx.length += 3
        }
        idx.data[id * 3] = out[k]![0]!
        idx.data[id * 3 + 1] = out[k]![1]!
        idx.data[id * 3 + 2] = out[k]![2]!
        for (const x of out[k]!) trisOf(x).add(id)
        if (wasActive) nextActive.add(id)
      }
      splits++
    }
    // Active triangles that were not split keep being checked only if they still have long edges.
    active = nextActive
  }

  return {
    positions: pos.data.slice(0, pos.length),
    indices: idx.data.slice(0, idx.length),
    attributes: attrs.map((a) => a.buf.data.slice(0, a.buf.length)),
    splits,
  }
}
