import type { MeshData } from '../mesh/mesh-data'
import { lscm } from './lscm'
import { edgeKey, seamSet, weldIds } from './seams'

/**
 * Automatic UV unwrapping and packing (pure, runs in a worker).
 *
 * smartUnwrap — like Blender's Smart UV Project: neighbouring triangles whose normals
 * stay within `angleLimit` of the island's seed normal form an island; each island is
 * projected on its plane, optionally rotated to its tightest box, and all islands are
 * packed in the 0..1 square with a margin. Vertices are split along island borders.
 *
 * packIslands — re-packs the existing UV islands (connected triangles) without
 * changing their shape.
 */
export interface UnwrapOptions {
  /** Max angle (degrees) between a triangle and its island's seed normal. */
  angleLimit?: number
  /** Gap between islands, as a fraction of the UV square. */
  margin?: number
  /** Rotate islands to their minimal bounding box. */
  rotate?: boolean
}
type Progress = (p: number) => void

type V3 = [number, number, number]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a: V3) => Math.hypot(a[0], a[1], a[2])
const normalize = (a: V3): V3 => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** An island: triangle list with one 2D point per triangle corner. */
interface Island {
  tris: number[]
  /** uv per corner: [tri0 c0 u, v, c1 u, v, c2 u, v, tri1 …] */
  uv: number[]
}

export function smartUnwrap(mesh: MeshData, options: UnwrapOptions = {}, progress?: Progress): MeshData {
  const { angleLimit = 66, margin = 0.01, rotate = true } = options
  const p = mesh.positions
  const idx = mesh.indices
  const triCount = idx.length / 3
  if (triCount === 0) return mesh
  const pos = (v: number): V3 => [p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!]

  // Weld by position so islands can grow across already-split vertices.
  const weld = new Map<string, number>()
  const welded = new Uint32Array(p.length / 3)
  for (let v = 0; v < welded.length; v++) {
    const k = `${Math.round(p[v * 3]! * 1e5)},${Math.round(p[v * 3 + 1]! * 1e5)},${Math.round(p[v * 3 + 2]! * 1e5)}`
    let w = weld.get(k)
    if (w === undefined) weld.set(k, (w = weld.size))
    welded[v] = w
  }

  const normals: V3[] = []
  const areas = new Float64Array(triCount)
  const edgeTris = new Map<string, number[]>()
  for (let t = 0; t < triCount; t++) {
    const a = pos(idx[t * 3]!), b = pos(idx[t * 3 + 1]!), c = pos(idx[t * 3 + 2]!)
    const n = cross(sub(b, a), sub(c, a))
    areas[t] = len(n) / 2
    normals.push(normalize(n))
    for (let k = 0; k < 3; k++) {
      const wa = welded[idx[t * 3 + k]!]!, wb = welded[idx[t * 3 + ((k + 1) % 3)]!]!
      const key = wa < wb ? `${wa}_${wb}` : `${wb}_${wa}`
      const list = edgeTris.get(key)
      if (list) list.push(t)
      else edgeTris.set(key, [t])
    }
  }
  progress?.(0.15)

  // Grow islands from the largest triangles.
  const cosLimit = Math.cos((angleLimit * Math.PI) / 180)
  const chartOf = new Int32Array(triCount).fill(-1)
  const order = Array.from({ length: triCount }, (_, i) => i).sort((a, b) => areas[b]! - areas[a]!)
  const charts: { tris: number[]; normal: V3 }[] = []
  for (const seed of order) {
    if (chartOf[seed] !== -1) continue
    const id = charts.length
    const n0 = normals[seed]!
    const tris: number[] = []
    const queue = [seed]
    chartOf[seed] = id
    while (queue.length) {
      const t = queue.pop()!
      tris.push(t)
      for (let k = 0; k < 3; k++) {
        const wa = welded[idx[t * 3 + k]!]!, wb = welded[idx[t * 3 + ((k + 1) % 3)]!]!
        for (const o of edgeTris.get(wa < wb ? `${wa}_${wb}` : `${wb}_${wa}`) ?? []) {
          if (chartOf[o] !== -1 || dot(normals[o]!, n0) < cosLimit) continue
          chartOf[o] = id
          queue.push(o)
        }
      }
    }
    const n: V3 = [0, 0, 0]
    for (const t of tris) for (let a = 0; a < 3; a++) n[a] = n[a]! + normals[t]![a]! * areas[t]!
    charts.push({ tris, normal: len(n) > 0 ? normalize(n) : n0 })
  }
  progress?.(0.4)

  // Project every island on its plane (world units, so texel density is uniform).
  const islands: Island[] = charts.map(({ tris, normal }) => {
    const helper: V3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
    const u = normalize(cross(helper, normal))
    const v = cross(normal, u)
    const uv: number[] = []
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const q = pos(idx[t * 3 + k]!)
        uv.push(dot(q, u), dot(q, v))
      }
    }
    return { tris, uv }
  })
  progress?.(0.55)

  packInPlace(islands, margin, rotate)
  progress?.(0.85)

  // Build the output, splitting vertices that belong to several islands.
  const remap = new Map<string, number>()
  const outPos: number[] = []
  const outNrm: number[] = []
  const outUv: number[] = []
  const outCol: number[] = []
  const outIdx = new Uint32Array(idx.length)
  const firstOut = new Map<number, number>()
  islands.forEach((island, i) => {
    island.tris.forEach((t, ti) => {
      for (let k = 0; k < 3; k++) {
        const v = idx[t * 3 + k]!
        const key = `${v}:${i}`
        let n = remap.get(key)
        if (n === undefined) {
          n = outPos.length / 3
          remap.set(key, n)
          outPos.push(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!)
          if (mesh.normals) outNrm.push(mesh.normals[v * 3]!, mesh.normals[v * 3 + 1]!, mesh.normals[v * 3 + 2]!)
          if (mesh.colors) outCol.push(mesh.colors[v * 3]!, mesh.colors[v * 3 + 1]!, mesh.colors[v * 3 + 2]!)
          outUv.push(island.uv[(ti * 3 + k) * 2]!, island.uv[(ti * 3 + k) * 2 + 1]!)
          if (!firstOut.has(welded[v]!)) firstOut.set(welded[v]!, n)
        }
        outIdx[t * 3 + k] = n
      }
    })
  })
  progress?.(1)
  return {
    positions: Float32Array.from(outPos),
    ...(mesh.normals ? { normals: Float32Array.from(outNrm) } : {}),
    ...(mesh.colors ? { colors: Float32Array.from(outCol) } : {}),
    uvs: Float32Array.from(outUv),
    indices: outIdx,
    ...(mesh.seams ? { seams: remapSeams(mesh.seams, welded, firstOut) } : {}),
  }
}

/** Seams after vertices were split: each end goes to an output vertex at the same position. */
function remapSeams(seams: Uint32Array, welded: Uint32Array, firstOut: Map<number, number>): Uint32Array {
  const list: number[] = []
  for (let i = 0; i + 1 < seams.length; i += 2) {
    const a = firstOut.get(welded[seams[i]!]!), b = firstOut.get(welded[seams[i + 1]!]!)
    if (a !== undefined && b !== undefined) list.push(a, b)
  }
  return Uint32Array.from(list)
}

/**
 * Unwrap by seams (B7.1): the surface is cut along the marked seams (and its open borders); each
 * resulting piece is flattened with LSCM (least angle distortion), scaled to its real area so the
 * texel density is even, and all pieces are packed. A piece the seams do not open (a closed
 * surface, like a sphere with no seam) falls back to the angle-based charts of smartUnwrap.
 * Returns the mesh with split vertices, UVs and its seams re-indexed; `closedPieces` counts the
 * fallbacks so the UI can suggest more seams.
 */
export function seamUnwrap(mesh: MeshData, options: UnwrapOptions = {}, progress?: Progress): MeshData & { closedPieces: number } {
  const { margin = 0.01, rotate = true } = options
  const p = mesh.positions
  const idx = mesh.indices
  const triCount = idx.length / 3
  if (!triCount) return { ...mesh, closedPieces: 0 }
  const { ids } = weldIds(p)
  const seams = seamSet(mesh, ids)
  // Welded edge → triangles; a non-seam edge shared by exactly two triangles joins them.
  const edgeTris = new Map<number, number[]>()
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const a = ids[idx[t * 3 + k]!]!, b = ids[idx[t * 3 + ((k + 1) % 3)]!]!
      if (a === b) continue
      const key = edgeKey(a, b)
      const l = edgeTris.get(key)
      if (l) l.push(t)
      else edgeTris.set(key, [t])
    }
  }
  const joins = (key: number) => !seams.has(key) && edgeTris.get(key)?.length === 2
  // Corner (t, k) → cut vertex: corners of one welded vertex are the same point unless a seam
  // (or an open border) separates them in the fan around it.
  const parent = Int32Array.from({ length: triCount * 3 }, (_, i) => i)
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]!]!
    return x
  }
  const unite = (x: number, y: number) => {
    const rx = find(x), ry = find(y)
    if (rx !== ry) parent[rx] = ry
  }
  for (const [key, list] of edgeTris) {
    if (!joins(key)) continue
    const [t0, t1] = list as [number, number]
    // The two corners at each end of the shared edge are the same cut vertex.
    for (let k0 = 0; k0 < 3; k0++) {
      for (let k1 = 0; k1 < 3; k1++) {
        if (ids[idx[t0 * 3 + k0]!] !== ids[idx[t1 * 3 + k1]!]) continue
        const w = ids[idx[t0 * 3 + k0]!]!
        const a = ids[idx[t0 * 3 + ((k0 + 1) % 3)]!]!, b = ids[idx[t0 * 3 + ((k0 + 2) % 3)]!]!
        if (edgeKey(w, a) === key || edgeKey(w, b) === key) unite(t0 * 3 + k0, t1 * 3 + k1)
      }
    }
  }
  progress?.(0.15)
  // Pieces: triangles connected across joining edges.
  const piece = new Int32Array(triCount).fill(-1)
  const pieces: number[][] = []
  for (let seed = 0; seed < triCount; seed++) {
    if (piece[seed] !== -1) continue
    const id = pieces.length
    const tris: number[] = []
    const stack = [seed]
    piece[seed] = id
    while (stack.length) {
      const t = stack.pop()!
      tris.push(t)
      for (let k = 0; k < 3; k++) {
        const a = ids[idx[t * 3 + k]!]!, b = ids[idx[t * 3 + ((k + 1) % 3)]!]!
        const key = edgeKey(a, b)
        if (!joins(key)) continue
        for (const o of edgeTris.get(key)!) {
          if (piece[o] !== -1) continue
          piece[o] = id
          stack.push(o)
        }
      }
    }
    pieces.push(tris)
  }
  progress?.(0.3)
  const islands: (Island & { corners: number[] })[] = []
  let closedPieces = 0
  pieces.forEach((tris) => {
    // Local vertices of the piece: one per cut vertex.
    const local = new Map<number, number>()
    const src: number[] = []
    const ltris = new Uint32Array(tris.length * 3)
    tris.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const c = find(t * 3 + k)
        let l = local.get(c)
        if (l === undefined) {
          l = src.length
          local.set(c, l)
          src.push(idx[t * 3 + k]!)
        }
        ltris[i * 3 + k] = l
      }
    })
    const lp = new Float64Array(src.length * 3)
    src.forEach((v, i) => lp.set([p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!], i * 3))
    // Border of the piece (edges used once): needed to open it.
    const count = new Map<string, number>()
    for (let i = 0; i < ltris.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const a = ltris[i + k]!, b = ltris[i + ((k + 1) % 3)]!
        const key = a < b ? `${a}_${b}` : `${b}_${a}`
        count.set(key, (count.get(key) ?? 0) + 1)
      }
    }
    const border: number[] = []
    for (const [key, c] of count) if (c === 1) border.push(...key.split('_').map(Number))
    let uv: Float64Array | null = null
    if (border.length) {
      // Pin the two border vertices farthest apart (approximated through the widest axis).
      const b = [...new Set(border)]
      let ax = 0, best = -1
      for (let a = 0; a < 3; a++) {
        let lo = Infinity, hi = -Infinity
        for (const v of b) {
          lo = Math.min(lo, lp[v * 3 + a]!)
          hi = Math.max(hi, lp[v * 3 + a]!)
        }
        if (hi - lo > best) {
          best = hi - lo
          ax = a
        }
      }
      let p0 = b[0]!, p1 = b[0]!
      for (const v of b) {
        if (lp[v * 3 + ax]! < lp[p0 * 3 + ax]!) p0 = v
        if (lp[v * 3 + ax]! > lp[p1 * 3 + ax]!) p1 = v
      }
      uv = lscm(lp, ltris, [p0, p1])
    }
    if (!uv) {
      // Closed (or degenerate) piece: angle-based charts for just these triangles.
      closedPieces++
      const sub: MeshData = { positions: Float32Array.from(lp), indices: ltris }
      const charted = smartUnwrap(sub, { margin: 0, rotate: false, angleLimit: options.angleLimit ?? 66 })
      const cuv = charted.uvs!
      // Charted triangles keep the order of `tris` (smartUnwrap writes indices per triangle).
      for (const group of uvIslands(charted)) {
        const uvList: number[] = []
        for (const t of group) {
          for (let k = 0; k < 3; k++) {
            const cv = charted.indices[t * 3 + k]!
            uvList.push(cuv[cv * 2]!, cuv[cv * 2 + 1]!)
          }
        }
        islands.push(scaled({ tris: group.map((t) => tris[t]!), uv: uvList, corners: group.flatMap((t) => [0, 1, 2].map((k) => tris[t]! * 3 + k)) }, p, idx))
      }
      return
    }
    const uvList: number[] = []
    const corners: number[] = []
    tris.forEach((t, i) => {
      for (let k = 0; k < 3; k++) {
        const l = ltris[i * 3 + k]!
        uvList.push(uv![l * 2]!, uv![l * 2 + 1]!)
        corners.push(t * 3 + k)
      }
    })
    islands.push(scaled({ tris, uv: uvList, corners }, p, idx))
  })
  progress?.(0.75)
  packInPlace(islands, margin, rotate)
  // Output vertices: one per (cut vertex, uv): corners of a cut vertex share the uv unless a
  // closed piece's charts split it again.
  const outPos: number[] = []
  const outNrm: number[] = []
  const outCol: number[] = []
  const outUv: number[] = []
  const outIdx = new Uint32Array(idx.length)
  const remap = new Map<string, number>()
  const firstOut = new Map<number, number>() // welded id → an output vertex (for the seams)
  for (const island of islands) {
    island.corners.forEach((corner, ci) => {
      const v = idx[corner]!
      const u = island.uv[ci * 2]!, w = island.uv[ci * 2 + 1]!
      const key = `${find(corner)}:${Math.round(u * 1e6)}:${Math.round(w * 1e6)}`
      let o = remap.get(key)
      if (o === undefined) {
        o = outPos.length / 3
        remap.set(key, o)
        outPos.push(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!)
        if (mesh.normals) outNrm.push(mesh.normals[v * 3]!, mesh.normals[v * 3 + 1]!, mesh.normals[v * 3 + 2]!)
        if (mesh.colors) outCol.push(mesh.colors[v * 3]!, mesh.colors[v * 3 + 1]!, mesh.colors[v * 3 + 2]!)
        outUv.push(u, w)
        if (!firstOut.has(ids[v]!)) firstOut.set(ids[v]!, o)
      }
      outIdx[corner] = o
    })
  }
  // Seams survive the re-indexing (same positions, new vertex numbers).
  const seamsOut = mesh.seams ? remapSeams(mesh.seams, ids, firstOut) : undefined
  progress?.(1)
  return {
    positions: Float32Array.from(outPos),
    ...(mesh.normals ? { normals: Float32Array.from(outNrm) } : {}),
    ...(mesh.colors ? { colors: Float32Array.from(outCol) } : {}),
    uvs: Float32Array.from(outUv),
    indices: outIdx,
    ...(seamsOut ? { seams: seamsOut } : {}),
    closedPieces,
  }
}

/** Scales an island's uv so its area matches the 3D area of its triangles (even texel density). */
function scaled<T extends Island>(island: T, p: Float32Array, idx: Uint32Array): T {
  let a3 = 0, a2 = 0
  island.tris.forEach((t, ti) => {
    const P = (k: number) => idx[t * 3 + k]! * 3
    const e1 = [p[P(1)]! - p[P(0)]!, p[P(1) + 1]! - p[P(0) + 1]!, p[P(1) + 2]! - p[P(0) + 2]!]
    const e2 = [p[P(2)]! - p[P(0)]!, p[P(2) + 1]! - p[P(0) + 1]!, p[P(2) + 2]! - p[P(0) + 2]!]
    a3 += Math.hypot(e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!) / 2
    const u = island.uv
    const o = ti * 6
    a2 += Math.abs((u[o + 2]! - u[o]!) * (u[o + 5]! - u[o + 1]!) - (u[o + 4]! - u[o]!) * (u[o + 3]! - u[o + 1]!)) / 2
  })
  const k = a2 > 1e-20 ? Math.sqrt(a3 / a2) : 1
  if (k !== 1) for (let i = 0; i < island.uv.length; i++) island.uv[i]! *= k
  return island
}

/** Number of UV islands (connected triangles sharing vertex indices). */
export function uvIslands(mesh: MeshData): number[][] {
  const idx = mesh.indices
  const parent = Array.from({ length: mesh.positions.length / 3 }, (_, i) => i)
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]!]!
    return x
  }
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(idx[t]!)
    parent[find(idx[t + 1]!)] = a
    parent[find(idx[t + 2]!)] = a
  }
  const groups = new Map<number, number[]>()
  for (let t = 0; t < idx.length / 3; t++) {
    const r = find(idx[t * 3]!)
    const g = groups.get(r)
    if (g) g.push(t)
    else groups.set(r, [t])
  }
  return [...groups.values()]
}

/** Re-packs the existing UV islands into the 0..1 square (shapes are kept). */
export function packIslands(mesh: MeshData, options: UnwrapOptions = {}, progress?: Progress): MeshData {
  if (!mesh.uvs) return smartUnwrap(mesh, options, progress)
  const { margin = 0.01, rotate = true } = options
  const uvs = mesh.uvs
  const idx = mesh.indices
  const groups = uvIslands(mesh)
  const islands: Island[] = groups.map((tris) => ({ tris, uv: tris.flatMap((t) => [0, 1, 2].flatMap((k) => [uvs[idx[t * 3 + k]! * 2]!, uvs[idx[t * 3 + k]! * 2 + 1]!])) }))
  progress?.(0.4)
  packInPlace(islands, margin, rotate)
  const out = new Float32Array(uvs.length)
  islands.forEach((island) =>
    island.tris.forEach((t, ti) => {
      for (let k = 0; k < 3; k++) {
        const v = idx[t * 3 + k]!
        out[v * 2] = island.uv[(ti * 3 + k) * 2]!
        out[v * 2 + 1] = island.uv[(ti * 3 + k) * 2 + 1]!
      }
    }),
  )
  progress?.(1)
  return { ...mesh, uvs: out }
}

// ── Packing ────────────────────────────────────────────────────────────────

function bounds(uv: number[]) {
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity
  for (let i = 0; i < uv.length; i += 2) {
    minU = Math.min(minU, uv[i]!)
    maxU = Math.max(maxU, uv[i]!)
    minV = Math.min(minV, uv[i + 1]!)
    maxV = Math.max(maxV, uv[i + 1]!)
  }
  return { minU, minV, w: maxU - minU, h: maxV - minV }
}

/** Rotates an island to the angle (0–90° in 5° steps) with the smallest bounding box. */
function rotateToMinBox(island: Island): void {
  let best = 0
  let bestArea = Infinity
  for (let deg = 0; deg < 90; deg += 5) {
    const a = (deg * Math.PI) / 180
    const c = Math.cos(a), s = Math.sin(a)
    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity
    for (let i = 0; i < island.uv.length; i += 2) {
      const u = island.uv[i]! * c - island.uv[i + 1]! * s
      const v = island.uv[i]! * s + island.uv[i + 1]! * c
      minU = Math.min(minU, u)
      maxU = Math.max(maxU, u)
      minV = Math.min(minV, v)
      maxV = Math.max(maxV, v)
    }
    const area = (maxU - minU) * (maxV - minV)
    if (area < bestArea - 1e-12) {
      bestArea = area
      best = a
    }
  }
  if (best === 0) return
  const c = Math.cos(best), s = Math.sin(best)
  for (let i = 0; i < island.uv.length; i += 2) {
    const u = island.uv[i]!, v = island.uv[i + 1]!
    island.uv[i] = u * c - v * s
    island.uv[i + 1] = u * s + v * c
  }
}

/** Shelf packing of all islands into the unit square (uniform scale for every island). */
function packInPlace(islands: Island[], margin: number, rotate: boolean): void {
  if (!islands.length) return
  if (rotate) islands.forEach(rotateToMinBox)
  const boxes = islands.map((island) => {
    const b = bounds(island.uv)
    // Lay islands "landscape" so shelves stay low.
    if (rotate && b.h > b.w) {
      for (let i = 0; i < island.uv.length; i += 2) {
        const u = island.uv[i]!
        island.uv[i] = island.uv[i + 1]!
        island.uv[i + 1] = -u
      }
      return { island, ...bounds(island.uv) }
    }
    return { island, ...b }
  })
  const area = boxes.reduce((s, b) => s + Math.max(b.w, 1e-9) * Math.max(b.h, 1e-9), 0)
  const pad = margin * Math.sqrt(area) * 1.2
  const maxW = Math.max(...boxes.map((b) => b.w + pad))
  const rowWidth = Math.max(maxW, Math.sqrt(area) * 1.15)
  boxes.sort((a, b) => b.h - a.h)

  let x = 0, y = 0, shelf = 0, width = 0
  const placed: { b: (typeof boxes)[number]; x: number; y: number }[] = []
  for (const b of boxes) {
    if (x > 0 && x + b.w + pad > rowWidth) {
      y += shelf
      x = 0
      shelf = 0
    }
    placed.push({ b, x: x + pad / 2, y: y + pad / 2 })
    x += b.w + pad
    shelf = Math.max(shelf, b.h + pad)
    width = Math.max(width, x)
  }
  const height = y + shelf
  const scale = 1 / Math.max(width, height, 1e-9)
  for (const { b, x: px, y: py } of placed) {
    const uv = b.island.uv
    for (let i = 0; i < uv.length; i += 2) {
      uv[i] = (uv[i]! - b.minU + px) * scale
      uv[i + 1] = (uv[i + 1]! - b.minV + py) * scale
    }
  }
}
