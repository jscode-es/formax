import type { MeshData } from './mesh-data'

export interface SeparateOptions {
  /**
   * Pieces whose boxes are closer than this (same units as the mesh) stay in one object: a shoe's
   * sole, laces and body are separate shells, but they belong together. Negative = every
   * connected shell becomes its own object.
   */
  gap?: number
  /** Shells with fewer triangles than this never make an object of their own: they go with the nearest piece. */
  minTriangles?: number
}

class Sets {
  private parent: Int32Array
  constructor(n: number) {
    this.parent = new Int32Array(n)
    for (let i = 0; i < n; i++) this.parent[i] = i
  }
  find(i: number): number {
    while (this.parent[i] !== i) {
      this.parent[i] = this.parent[this.parent[i]!]!
      i = this.parent[i]!
    }
    return i
  }
  union(a: number, b: number): void {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra !== rb) this.parent[rb] = ra
  }
}

interface Box {
  min: [number, number, number]
  max: [number, number, number]
  tris: number
}

const boxGap = (a: Box, b: Box): number => {
  let d2 = 0
  for (let k = 0; k < 3; k++) {
    const d = Math.max(0, a.min[k]! - b.max[k]!, b.min[k]! - a.max[k]!)
    d2 += d * d
  }
  return Math.sqrt(d2)
}

/**
 * Splits a mesh into its loose pieces (Modeling › Separate pieces), largest first. Two triangles
 * are connected when they share a vertex position, so UV seams (duplicated vertices) do not cut a
 * piece. Shells whose boxes touch (see `gap`) stay together, and tiny shells join the nearest
 * piece. UVs, colours, normals, seams, polygroups and quads are kept. A mesh that is one piece
 * comes back alone, as the same object.
 */
export function separatePieces(mesh: MeshData, options: SeparateOptions = {}): MeshData[] {
  const vertices = mesh.positions.length / 3
  const tris = mesh.indices.length / 3
  if (tris === 0) return [mesh]
  const { positions, indices } = mesh

  // 1. Vertices at the same position are one for connectivity (quantised to a fraction of the size).
  let lo = [Infinity, Infinity, Infinity]
  let hi = [-Infinity, -Infinity, -Infinity]
  for (let v = 0; v < vertices; v++)
    for (let k = 0; k < 3; k++) {
      const p = positions[v * 3 + k]!
      if (p < lo[k]!) lo[k] = p
      if (p > hi[k]!) hi[k] = p
    }
  const size = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) || 1
  const q = 1 / (size * 1e-6)
  const sets = new Sets(vertices)
  const seen = new Map<string, number>()
  for (let v = 0; v < vertices; v++) {
    const key = `${Math.round((positions[v * 3]! - lo[0]!) * q)},${Math.round((positions[v * 3 + 1]! - lo[1]!) * q)},${Math.round((positions[v * 3 + 2]! - lo[2]!) * q)}`
    const first = seen.get(key)
    if (first === undefined) seen.set(key, v)
    else sets.union(first, v)
  }
  for (let t = 0; t < tris; t++) {
    sets.union(indices[t * 3]!, indices[t * 3 + 1]!)
    sets.union(indices[t * 3]!, indices[t * 3 + 2]!)
  }

  // 2. Shells, with their boxes.
  const shellOf = new Map<number, number>()
  const boxes: Box[] = []
  const triShell = new Int32Array(tris)
  for (let t = 0; t < tris; t++) {
    const root = sets.find(indices[t * 3]!)
    let s = shellOf.get(root)
    if (s === undefined) {
      s = boxes.length
      shellOf.set(root, s)
      boxes.push({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], tris: 0 })
    }
    triShell[t] = s
    const box = boxes[s]!
    box.tris++
    for (let c = 0; c < 3; c++) {
      const v = indices[t * 3 + c]!
      for (let k = 0; k < 3; k++) {
        const p = positions[v * 3 + k]!
        if (p < box.min[k]!) box.min[k] = p
        if (p > box.max[k]!) box.max[k] = p
      }
    }
  }
  if (boxes.length === 1) return [mesh]

  // 3. Shells that touch stay together; then tiny groups join the nearest big one.
  const groups = new Sets(boxes.length)
  const gap = options.gap ?? -1
  if (gap >= 0) {
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) if (boxGap(boxes[a]!, boxes[b]!) <= gap) groups.union(a, b)
  }
  const groupBox = (): Map<number, Box> => {
    const out = new Map<number, Box>()
    boxes.forEach((box, s) => {
      const g = groups.find(s)
      const acc = out.get(g)
      if (!acc) out.set(g, { min: [...box.min], max: [...box.max], tris: box.tris })
      else {
        for (let k = 0; k < 3; k++) {
          acc.min[k] = Math.min(acc.min[k]!, box.min[k]!)
          acc.max[k] = Math.max(acc.max[k]!, box.max[k]!)
        }
        acc.tris += box.tris
      }
    })
    return out
  }
  const minTris = options.minTriangles ?? 0
  if (minTris > 0) {
    const merged = groupBox()
    const big = [...merged].filter(([, b]) => b.tris >= minTris)
    if (big.length > 0) {
      for (const [g, box] of merged) {
        if (box.tris >= minTris) continue
        let best = big[0]![0]
        let bestD = Infinity
        for (const [bg, bb] of big) {
          const d = boxGap(box, bb)
          if (d < bestD) {
            bestD = d
            best = bg
          }
        }
        groups.union(best, g)
      }
    }
  }
  const final = groupBox()
  if (final.size === 1) return [mesh]
  const order = [...final].sort((a, b) => b[1].tris - a[1].tris).map(([g]) => g)
  const pieceOf = new Map(order.map((g, i) => [g, i]))

  // 4. One mesh per piece, vertices and triangles in their original order.
  const triPiece = new Int32Array(tris)
  for (let t = 0; t < tris; t++) triPiece[t] = pieceOf.get(groups.find(triShell[t]!))!
  return buildPieces(mesh, triPiece, order.length)
}

/** One mesh per piece (triPiece[t] = piece of triangle t, 0..count-1), keeping every attribute. */
function buildPieces(mesh: MeshData, triPiece: Int32Array, count: number): MeshData[] {
  const vertices = mesh.positions.length / 3
  const tris = mesh.indices.length / 3
  const { positions, indices } = mesh
  const counts = new Array<number>(count).fill(0)
  for (let t = 0; t < tris; t++) counts[triPiece[t]!]!++
  const hasN = mesh.normals?.length === vertices * 3
  const hasUv = mesh.uvs?.length === vertices * 2
  const hasC = mesh.colors?.length === vertices * 3
  const hasG = mesh.polygroups?.length === tris
  const hasQ = mesh.quads?.length === tris
  return counts.map((_, p) => {
    const remap = new Int32Array(vertices).fill(-1)
    const kept: number[] = []
    const idx = new Uint32Array(counts[p]! * 3)
    const groupsOut = hasG ? new Uint32Array(counts[p]!) : undefined
    const quadsOut = hasQ ? new Uint8Array(counts[p]!) : undefined
    let n = 0
    for (let t = 0; t < tris; t++) {
      if (triPiece[t] !== p) continue
      for (let c = 0; c < 3; c++) {
        const v = indices[t * 3 + c]!
        if (remap[v] === -1) {
          remap[v] = kept.length
          kept.push(v)
        }
        idx[n * 3 + c] = remap[v]!
      }
      if (groupsOut) groupsOut[n] = mesh.polygroups![t]!
      if (quadsOut) quadsOut[n] = mesh.quads![t]!
      n++
    }
    const take = (src: Float32Array, width: number): Float32Array => {
      const out = new Float32Array(kept.length * width)
      kept.forEach((v, i) => {
        for (let k = 0; k < width; k++) out[i * width + k] = src[v * width + k]!
      })
      return out
    }
    const seams: number[] = []
    if (mesh.seams) for (let i = 0; i + 1 < mesh.seams.length; i += 2) if (remap[mesh.seams[i]!] !== -1 && remap[mesh.seams[i + 1]!] !== -1) seams.push(remap[mesh.seams[i]!]!, remap[mesh.seams[i + 1]!]!)
    return {
      positions: take(positions, 3),
      ...(hasN ? { normals: take(mesh.normals!, 3) } : {}),
      ...(hasUv ? { uvs: take(mesh.uvs!, 2) } : {}),
      ...(hasC ? { colors: take(mesh.colors!, 3) } : {}),
      ...(seams.length ? { seams: new Uint32Array(seams) } : {}),
      ...(groupsOut ? { polygroups: groupsOut } : {}),
      ...(quadsOut ? { quads: quadsOut } : {}),
      indices: idx,
    }
  })
}

/** Position key of each vertex (vertices at the same place share it), as in separatePieces. */
function positionKeys(mesh: MeshData): Int32Array {
  const { positions } = mesh
  const vertices = positions.length / 3
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let v = 0; v < vertices; v++)
    for (let k = 0; k < 3; k++) {
      const p = positions[v * 3 + k]!
      if (p < lo[k]!) lo[k] = p
      if (p > hi[k]!) hi[k] = p
    }
  const size = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) || 1
  const q = 1 / (size * 1e-6)
  const ids = new Map<string, number>()
  const out = new Int32Array(vertices)
  for (let v = 0; v < vertices; v++) {
    const key = `${Math.round((positions[v * 3]! - lo[0]!) * q)},${Math.round((positions[v * 3 + 1]! - lo[1]!) * q)},${Math.round((positions[v * 3 + 2]! - lo[2]!) * q)}`
    let id = ids.get(key)
    if (id === undefined) ids.set(key, (id = ids.size))
    out[v] = id
  }
  return out
}

/**
 * Parts with AI (ADR 0045): splits a mesh by a part label per triangle (P3-SAM), largest part first.
 * Triangles without a part (label < 0) and parts smaller than `minTriangles` take the part they
 * touch most (sharing a vertex position, so UV seams do not matter); whatever touches no part stays
 * together as one more piece. Every attribute is kept, as in separatePieces. Fewer than two parts:
 * the mesh comes back alone.
 */
export function splitByLabels(mesh: MeshData, labels: ArrayLike<number>, options: { minTriangles?: number } = {}): MeshData[] {
  const tris = mesh.indices.length / 3
  if (labels.length !== tris) throw new Error(`Expected ${tris} labels, got ${labels.length}`)
  if (tris === 0) return [mesh]
  const label = Int32Array.from(labels, (v) => (Number.isInteger(v) && v >= 0 ? v : -1))
  // Small parts are dissolved into their neighbours like unlabelled triangles.
  const minTris = options.minTriangles ?? 0
  if (minTris > 0) {
    const size = new Map<number, number>()
    for (const l of label) if (l >= 0) size.set(l, (size.get(l) ?? 0) + 1)
    const keep = [...size].filter(([, n]) => n >= minTris).length
    if (keep > 0) for (let t = 0; t < tris; t++) if (label[t]! >= 0 && size.get(label[t]!)! < minTris) label[t] = -1
  }
  // Unlabelled triangles take the most common part around their corners, wave after wave.
  const key = positionKeys(mesh)
  const { indices } = mesh
  for (let pending = true; pending; ) {
    pending = false
    const around = new Map<number, Map<number, number>>()
    for (let t = 0; t < tris; t++) {
      const l = label[t]!
      if (l < 0) continue
      for (let c = 0; c < 3; c++) {
        const k = key[indices[t * 3 + c]!]!
        let m = around.get(k)
        if (!m) around.set(k, (m = new Map()))
        m.set(l, (m.get(l) ?? 0) + 1)
      }
    }
    const next = label.slice()
    for (let t = 0; t < tris; t++) {
      if (label[t]! >= 0) continue
      const votes = new Map<number, number>()
      for (let c = 0; c < 3; c++) for (const [l, n] of around.get(key[indices[t * 3 + c]!]!) ?? []) votes.set(l, (votes.get(l) ?? 0) + n)
      let best = -1
      let bestN = 0
      for (const [l, n] of votes) if (n > bestN || (n === bestN && l < best)) [best, bestN] = [l, n]
      if (best >= 0) {
        next[t] = best
        pending = true
      }
    }
    label.set(next)
  }
  // Pieces, largest first; triangles that touch no part form the last one.
  const counts = new Map<number, number>()
  for (const l of label) counts.set(l, (counts.get(l) ?? 0) + 1)
  const order = [...counts].sort((a, b) => (a[0] < 0 ? 1 : b[0] < 0 ? -1 : b[1] - a[1] || a[0] - b[0])).map(([l]) => l)
  if (order.length < 2) return [mesh]
  const pieceOf = new Map(order.map((l, i) => [l, i]))
  return buildPieces(mesh, Int32Array.from(label, (l) => pieceOf.get(l)!), order.length)
}
