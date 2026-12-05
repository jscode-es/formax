import type { MeshData } from '../mesh/mesh-data'
import { polygonFaces, quadFlags } from '../mesh/quads'

/**
 * Editable polygon mesh (pure data, immutable-by-convention).
 * - `positions`: welded vertices, xyz flat array.
 * - `faces`: polygons as vertex index loops (CCW seen from outside).
 * - `faceUvs`: per-face, per-corner uv (2 numbers per corner), parallel to `faces`.
 */
export interface EditMesh {
  positions: number[]
  faces: number[][]
  faceUvs: number[][]
}

export type Vec3 = [number, number, number]
export type SelectMode = 'vertex' | 'edge' | 'face'

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

export const vertex = (e: EditMesh, i: number): Vec3 => [e.positions[i * 3]!, e.positions[i * 3 + 1]!, e.positions[i * 3 + 2]!]
export const vertexCount = (e: EditMesh) => e.positions.length / 3
export const edgeKey = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`)
export const parseEdge = (key: string): [number, number] => key.split('_').map(Number) as [number, number]

export function faceNormal(e: EditMesh, f: number): Vec3 {
  // Newell's method: robust for any planar-ish polygon.
  const loop = e.faces[f]!
  const n: Vec3 = [0, 0, 0]
  for (let i = 0; i < loop.length; i++) {
    const a = vertex(e, loop[i]!), b = vertex(e, loop[(i + 1) % loop.length]!)
    n[0] += (a[1] - b[1]) * (a[2] + b[2])
    n[1] += (a[2] - b[2]) * (a[0] + b[0])
    n[2] += (a[0] - b[0]) * (a[1] + b[1])
  }
  return norm(n)
}

export function faceCenter(e: EditMesh, f: number): Vec3 {
  const loop = e.faces[f]!
  const c: Vec3 = [0, 0, 0]
  for (const v of loop) {
    const p = vertex(e, v)
    c[0] += p[0]
    c[1] += p[1]
    c[2] += p[2]
  }
  return [c[0] / loop.length, c[1] / loop.length, c[2] / loop.length]
}

/** Unique edges as "a_b" keys, in a stable order. */
export function edges(e: EditMesh): string[] {
  const set = new Set<string>()
  for (const loop of e.faces) for (let i = 0; i < loop.length; i++) set.add(edgeKey(loop[i]!, loop[(i + 1) % loop.length]!))
  return [...set]
}

/** Faces adjacent to each edge key. */
export function edgeFaces(e: EditMesh): Map<string, number[]> {
  const map = new Map<string, number[]>()
  e.faces.forEach((loop, f) => {
    for (let i = 0; i < loop.length; i++) {
      const k = edgeKey(loop[i]!, loop[(i + 1) % loop.length]!)
      const list = map.get(k)
      if (list) list.push(f)
      else map.set(k, [f])
    }
  })
  return map
}

// ── Conversion ─────────────────────────────────────────────────────────────

/** Builds an EditMesh from triangles: welds vertices by distance and merges coplanar triangle pairs into quads. */
export function fromMeshData(m: MeshData, weld = 1e-5): EditMesh {
  const p = m.positions
  const remap = new Uint32Array(p.length / 3)
  const positions: number[] = []
  const grid = new Map<string, number>()
  const q = (v: number) => Math.round(v / weld)
  for (let i = 0; i < p.length / 3; i++) {
    const key = `${q(p[i * 3]!)},${q(p[i * 3 + 1]!)},${q(p[i * 3 + 2]!)}`
    let idx = grid.get(key)
    if (idx === undefined) {
      idx = positions.length / 3
      positions.push(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!)
      grid.set(key, idx)
    }
    remap[i] = idx
  }

  // Quad faces of the mesh (B10.2) come in as quads; without them, coplanar pairs are joined.
  const { loops, sizes } = polygonFaces(m)
  const faces: number[][] = []
  const faceUvs: number[][] = []
  let o = 0
  for (const size of sizes) {
    const src = Array.from(loops.subarray(o, o + size))
    o += size
    const loop = src.map((i) => remap[i]!)
    if (new Set(loop).size < size) continue
    faces.push(loop)
    faceUvs.push(src.flatMap((i) => (m.uvs ? [m.uvs[i * 2]!, m.uvs[i * 2 + 1]!] : [0, 0])))
  }
  const e = { positions, faces, faceUvs }
  return quadFlags(m)?.includes(1) ? e : trisToQuads(e)
}

/** Joins pairs of coplanar triangles that share an edge into quads (greedy). */
export function trisToQuads(e: EditMesh, angleTolerance = 1e-3): EditMesh {
  const used = new Set<number>()
  const adjacency = edgeFaces(e)
  const faces: number[][] = []
  const faceUvs: number[][] = []
  e.faces.forEach((loop, f) => {
    if (used.has(f)) return
    if (loop.length === 3) {
      const n = faceNormal(e, f)
      // Only pair across the longest edge of both triangles (the original quad's diagonal);
      // otherwise coplanar grids pair neighbouring cells and leave stray triangles.
      const i = longestEdgeIndex(e, loop)
      {
        const a = loop[i]!, b = loop[(i + 1) % 3]!
        const other = (adjacency.get(edgeKey(a, b)) ?? []).find(
          (g) => g !== f && !used.has(g) && e.faces[g]!.length === 3 && isLongestEdge(e, e.faces[g]!, a, b),
        )
        if (other === undefined || 1 - dot(n, faceNormal(e, other)) > angleTolerance) {
          used.add(f)
          faces.push(loop)
          faceUvs.push(e.faceUvs[f]!)
          return
        }
        const oLoop = e.faces[other]!
        const opposite = oLoop.find((v) => v !== a && v !== b)!
        const c = loop[(i + 2) % 3]!
        // Quad order keeps winding: a → opposite → b → c
        const quad = [a, opposite, b, c]
        if (!isConvexQuad(e, quad, n)) {
          used.add(f)
          faces.push(loop)
          faceUvs.push(e.faceUvs[f]!)
          return
        }
        const uvOf = (faceIdx: number, v: number) => {
          const k = e.faces[faceIdx]!.indexOf(v)
          return [e.faceUvs[faceIdx]![k * 2]!, e.faceUvs[faceIdx]![k * 2 + 1]!]
        }
        faces.push(quad)
        faceUvs.push([...uvOf(f, a), ...uvOf(other, opposite), ...uvOf(f, b), ...uvOf(f, c)])
        used.add(f).add(other)
        return
      }
    }
    used.add(f)
    faces.push(loop)
    faceUvs.push(e.faceUvs[f]!)
  })
  return { positions: e.positions, faces, faceUvs }
}

const edgeLength2 = (e: EditMesh, a: number, b: number) => {
  const d = sub(vertex(e, a), vertex(e, b))
  return dot(d, d)
}

function longestEdgeIndex(e: EditMesh, tri: number[]): number {
  let best = 0, bestLen = -1
  for (let i = 0; i < 3; i++) {
    const l = edgeLength2(e, tri[i]!, tri[(i + 1) % 3]!)
    if (l > bestLen + 1e-12) {
      bestLen = l
      best = i
    }
  }
  return best
}

function isLongestEdge(e: EditMesh, tri: number[], a: number, b: number): boolean {
  const i = longestEdgeIndex(e, tri)
  return edgeKey(tri[i]!, tri[(i + 1) % 3]!) === edgeKey(a, b)
}

function isConvexQuad(e: EditMesh, quad: number[], n: Vec3): boolean {
  for (let i = 0; i < 4; i++) {
    const a = vertex(e, quad[i]!), b = vertex(e, quad[(i + 1) % 4]!), c = vertex(e, quad[(i + 2) % 4]!)
    if (dot(cross(sub(b, a), sub(c, b)), n) <= 0) return false
  }
  return true
}

export interface Triangulated {
  mesh: MeshData
  /** For each output triangle, the EditMesh face it came from (picking). */
  faceOfTriangle: Uint32Array
}

/** Fan-triangulates faces; vertices are split per face so faces render flat (hard edges). */
export function toMeshData(e: EditMesh): Triangulated {
  let corners = 0, tris = 0
  for (const loop of e.faces) {
    corners += loop.length
    tris += loop.length - 2
  }
  const positions = new Float32Array(corners * 3)
  const normals = new Float32Array(corners * 3)
  const uvs = new Float32Array(corners * 2)
  const indices = new Uint32Array(tris * 3)
  const faceOfTriangle = new Uint32Array(tris)
  // A quad's fan gives two consecutive triangles: mark them as one quad face (MeshData.quads).
  const quads = new Uint8Array(tris)
  let c = 0, t = 0
  e.faces.forEach((loop, f) => {
    const n = faceNormal(e, f)
    const base = c
    loop.forEach((v, k) => {
      positions.set(vertex(e, v), c * 3)
      normals.set(n, c * 3)
      uvs[c * 2] = e.faceUvs[f]?.[k * 2] ?? 0
      uvs[c * 2 + 1] = e.faceUvs[f]?.[k * 2 + 1] ?? 0
      c++
    })
    if (loop.length === 4) quads[t] = 1
    for (let k = 1; k < loop.length - 1; k++) {
      indices.set([base, base + k, base + k + 1], t * 3)
      faceOfTriangle[t++] = f
    }
  })
  return { mesh: { positions, normals, uvs, indices, ...(quads.includes(1) ? { quads } : {}) }, faceOfTriangle }
}

// ── Selection helpers ──────────────────────────────────────────────────────

/** Vertices touched by a selection in any mode. */
export function selectionVertices(e: EditMesh, mode: SelectMode, ids: readonly (number | string)[]): number[] {
  const set = new Set<number>()
  if (mode === 'vertex') ids.forEach((i) => set.add(Number(i)))
  else if (mode === 'edge') ids.forEach((k) => parseEdge(String(k)).forEach((v) => set.add(v)))
  else ids.forEach((f) => e.faces[Number(f)]?.forEach((v) => set.add(v)))
  return [...set]
}

export function selectionCenter(e: EditMesh, verts: readonly number[]): Vec3 {
  if (!verts.length) return [0, 0, 0]
  const c: Vec3 = [0, 0, 0]
  for (const v of verts) {
    const p = vertex(e, v)
    c[0] += p[0]
    c[1] += p[1]
    c[2] += p[2]
  }
  return [c[0] / verts.length, c[1] / verts.length, c[2] / verts.length]
}
