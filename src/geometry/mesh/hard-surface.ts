import { computeBounds, type MeshData } from './mesh-data'

/**
 * Hard-surface clean-up for generated meshes (pure). AI generators extract their surface from a
 * voxel field, which rounds every sharp edge; for box-like objects (furniture, buildings, props):
 *
 * - straightenPlanes: finds near-flat regions (faces grown across edges while their normals stay
 *   within `planeAngle` of the region), fits a plane to each large one and moves its vertices
 *   onto it. A vertex shared by two or three planes goes to their intersection, which rebuilds the
 *   sharp edge or corner. Moves are capped so curved parts are left alone.
 * - autoSmoothNormals: normals smooth within faces closer than `angle`, hard across sharper edges
 *   (vertices are split there), like Blender's "shade auto smooth".
 */

export interface StraightenOptions {
  /** Max angle (degrees) between a face and its region to belong to it. */
  planeAngle: number
  /** Smallest region kept, as a fraction of the total area. */
  minRegion: number
  /** Largest move, as a fraction of the bounding-box diagonal. */
  maxMove: number
  /** How many vertex rings away a rounded-edge vertex looks for the flat regions around it. */
  bevelRings: number
}

export const DEFAULT_STRAIGHTEN: StraightenOptions = { planeAngle: 12, minRegion: 0.004, maxMove: 0.03, bevelRings: 3 }

type V3 = [number, number, number]

/** Vertices welded by position: original vertex → welded id. */
function weld(p: Float32Array, eps: number): { map: Uint32Array; count: number } {
  const map = new Uint32Array(p.length / 3)
  const ids = new Map<string, number>()
  const q = 1 / eps
  for (let v = 0; v < map.length; v++) {
    const key = `${Math.round(p[v * 3]! * q)},${Math.round(p[v * 3 + 1]! * q)},${Math.round(p[v * 3 + 2]! * q)}`
    let id = ids.get(key)
    if (id === undefined) {
      id = ids.size
      ids.set(key, id)
    }
    map[v] = id
  }
  return { map, count: ids.size }
}

function faceNormals(p: Float32Array, idx: Uint32Array): { normals: Float32Array; areas: Float32Array; centroids: Float32Array } {
  const tris = idx.length / 3
  const normals = new Float32Array(tris * 3)
  const areas = new Float32Array(tris)
  const centroids = new Float32Array(tris * 3)
  for (let t = 0; t < tris; t++) {
    const a = idx[t * 3]! * 3, b = idx[t * 3 + 1]! * 3, c = idx[t * 3 + 2]! * 3
    const abx = p[b]! - p[a]!, aby = p[b + 1]! - p[a + 1]!, abz = p[b + 2]! - p[a + 2]!
    const acx = p[c]! - p[a]!, acy = p[c + 1]! - p[a + 1]!, acz = p[c + 2]! - p[a + 2]!
    const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx
    const len = Math.hypot(nx, ny, nz)
    areas[t] = len / 2
    if (len > 0) {
      normals[t * 3] = nx / len
      normals[t * 3 + 1] = ny / len
      normals[t * 3 + 2] = nz / len
    }
    for (let k = 0; k < 3; k++) centroids[t * 3 + k] = (p[a + k]! + p[b + k]! + p[c + k]!) / 3
  }
  return { normals, areas, centroids }
}

/** Triangles across each welded edge. */
function edgeNeighbours(idx: Uint32Array, map: Uint32Array): number[][] {
  const tris = idx.length / 3
  const byEdge = new Map<number, number[]>()
  const n = map.length + 1
  for (let t = 0; t < tris; t++)
    for (let e = 0; e < 3; e++) {
      const a = map[idx[t * 3 + e]!]!
      const b = map[idx[t * 3 + ((e + 1) % 3)]!]!
      const key = a < b ? a * n + b : b * n + a
      const list = byEdge.get(key)
      if (list) list.push(t)
      else byEdge.set(key, [t])
    }
  const out: number[][] = Array.from({ length: tris }, () => [])
  for (const list of byEdge.values()) for (const t of list) for (const u of list) if (u !== t) out[t]!.push(u)
  return out
}

export function straightenPlanes(mesh: MeshData, options: Partial<StraightenOptions> = {}): { mesh: MeshData; planes: number; moved: number } {
  const o = { ...DEFAULT_STRAIGHTEN, ...options }
  const p = mesh.positions
  const idx = mesh.indices
  const tris = idx.length / 3
  const b = computeBounds(mesh)
  const diag = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) || 1
  const { map, count } = weld(p, diag * 1e-6)
  const { normals, areas, centroids } = faceNormals(p, idx)
  const neighbours = edgeNeighbours(idx, map)
  const cosLimit = Math.cos((o.planeAngle * Math.PI) / 180)

  // Region growing: each region compares against its running mean normal.
  const region = new Int32Array(tris).fill(-1)
  const planes: { n: V3; d: number }[] = []
  let totalArea = 0
  for (let t = 0; t < tris; t++) totalArea += areas[t]!
  const regionOfPlane: number[] = []
  let regionCount = 0
  for (let seed = 0; seed < tris; seed++) {
    if (region[seed]! >= 0 || areas[seed]! === 0) continue
    const id = regionCount++
    const sum: V3 = [normals[seed * 3]! * areas[seed]!, normals[seed * 3 + 1]! * areas[seed]!, normals[seed * 3 + 2]! * areas[seed]!]
    let area = areas[seed]!
    let cx = centroids[seed * 3]! * areas[seed]!, cy = centroids[seed * 3 + 1]! * areas[seed]!, cz = centroids[seed * 3 + 2]! * areas[seed]!
    region[seed] = id
    const members = [seed]
    const stack = [seed]
    while (stack.length) {
      const t = stack.pop()!
      for (const u of neighbours[t]!) {
        if (region[u]! >= 0 || areas[u]! === 0) continue
        const len = Math.hypot(sum[0], sum[1], sum[2]) || 1
        const dot = (normals[u * 3]! * sum[0] + normals[u * 3 + 1]! * sum[1] + normals[u * 3 + 2]! * sum[2]) / len
        if (dot < cosLimit) continue
        region[u] = id
        const w = areas[u]!
        sum[0] += normals[u * 3]! * w
        sum[1] += normals[u * 3 + 1]! * w
        sum[2] += normals[u * 3 + 2]! * w
        cx += centroids[u * 3]! * w
        cy += centroids[u * 3 + 1]! * w
        cz += centroids[u * 3 + 2]! * w
        area += w
        members.push(u)
        stack.push(u)
      }
    }
    // Thin strips are the facets of a rounded edge, not flat faces: width ≈ area / length.
    let reach = 0
    for (const m of members) reach = Math.max(reach, Math.hypot(centroids[m * 3]! - cx / area, centroids[m * 3 + 1]! - cy / area, centroids[m * 3 + 2]! - cz / area))
    const width = area / Math.max(2 * reach, 1e-12)
    if (area >= totalArea * o.minRegion && width >= o.maxMove * diag) {
      const len = Math.hypot(sum[0], sum[1], sum[2]) || 1
      const n: V3 = [sum[0] / len, sum[1] / len, sum[2] / len]
      planes.push({ n, d: (n[0] * cx + n[1] * cy + n[2] * cz) / area })
      regionOfPlane[id] = planes.length - 1
    }
  }

  // Planes touching each welded vertex.
  const vertexPlanes: Set<number>[] = Array.from({ length: count }, () => new Set())
  for (let t = 0; t < tris; t++) {
    const plane = regionOfPlane[region[t]!]
    if (plane === undefined) continue
    for (let k = 0; k < 3; k++) vertexPlanes[map[idx[t * 3 + k]!]!]!.add(plane)
  }

  // Rounded edges: vertices of the bevel band between two flat regions belong to neither. Give
  // them the planes found a few rings away that pass close to them, so the edge is rebuilt.
  const ring: Set<number>[] = Array.from({ length: count }, () => new Set())
  for (let t = 0; t < tris; t++)
    for (let k = 0; k < 3; k++) {
      const a = map[idx[t * 3 + k]!]!
      const c = map[idx[t * 3 + ((k + 1) % 3)]!]!
      ring[a]!.add(c)
      ring[c]!.add(a)
    }
  const borrowed: Set<number>[] = Array.from({ length: count }, () => new Set())
  for (let w = 0; w < count; w++) {
    if (vertexPlanes[w]!.size) continue
    let frontier = [w]
    const visited = new Set(frontier)
    for (let depth = 0; depth < o.bevelRings && frontier.length; depth++) {
      const next: number[] = []
      for (const f of frontier)
        for (const nb of ring[f]!) {
          if (visited.has(nb)) continue
          visited.add(nb)
          next.push(nb)
          for (const pl of vertexPlanes[nb]!) borrowed[w]!.add(pl)
        }
      frontier = next
    }
  }

  // Welded positions (first original vertex of each).
  const welded = new Float64Array(count * 3)
  const seen = new Uint8Array(count)
  for (let v = 0; v < map.length; v++) {
    const w = map[v]!
    if (seen[w]) continue
    seen[w] = 1
    welded.set([p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!], w * 3)
  }
  const maxMove = o.maxMove * diag
  const out = new Float64Array(welded)
  let moved = 0
  const cosDistinct = Math.cos((2 * o.planeAngle * Math.PI) / 180)
  for (let w = 0; w < count; w++) {
    const x: V3 = [welded[w * 3]!, welded[w * 3 + 1]!, welded[w * 3 + 2]!]
    let list = [...vertexPlanes[w]!].map((i) => planes[i]!)
    if (!list.length) {
      // Bevel vertex: only planes passing near it, and only when at least two meet there.
      list = [...borrowed[w]!].map((i) => planes[i]!).filter((pl) => Math.abs(pl.n[0] * x[0] + pl.n[1] * x[1] + pl.n[2] * x[2] - pl.d) <= maxMove)
      if (list.length < 2) continue
    }
    // Keep planes that really differ (near-parallel ones would pull the vertex back and forth), at most three.
    const distinct: typeof list = []
    for (const pl of list) if (distinct.every((q) => Math.abs(q.n[0] * pl.n[0] + q.n[1] * pl.n[1] + q.n[2] * pl.n[2]) < cosDistinct)) distinct.push(pl)
    list = distinct.slice(0, 3)
    if (!list.length) continue
    for (let iter = 0; iter < (list.length === 1 ? 1 : 24); iter++)
      for (const pl of list) {
        const dist = pl.n[0] * x[0] + pl.n[1] * x[1] + pl.n[2] * x[2] - pl.d
        x[0] -= dist * pl.n[0]
        x[1] -= dist * pl.n[1]
        x[2] -= dist * pl.n[2]
      }
    const move = Math.hypot(x[0] - welded[w * 3]!, x[1] - welded[w * 3 + 1]!, x[2] - welded[w * 3 + 2]!)
    if (!Number.isFinite(move) || move > maxMove) continue
    out.set(x, w * 3)
    if (move > 0) moved++
  }
  const positions = new Float32Array(p.length)
  for (let v = 0; v < map.length; v++) {
    const w = map[v]!
    positions[v * 3] = out[w * 3]!
    positions[v * 3 + 1] = out[w * 3 + 1]!
    positions[v * 3 + 2] = out[w * 3 + 2]!
  }
  const { normals: _n, ...rest } = mesh
  return { mesh: { ...rest, positions }, planes: planes.length, moved }
}

/**
 * Normals smooth across edges flatter than `angle` and hard across sharper ones: each vertex is
 * split into one copy per group of its faces that stay within `angle` of each other.
 * UVs, colours, polygroups and quads are kept; UV seams are dropped (their vertex ids change).
 */
export function autoSmoothNormals(mesh: MeshData, angle = 30): MeshData {
  const p = mesh.positions
  const idx = mesh.indices
  const tris = idx.length / 3
  const { normals, areas } = faceNormals(p, idx)
  const cosLimit = Math.cos((angle * Math.PI) / 180)
  const facesOf: number[][] = Array.from({ length: p.length / 3 }, () => [])
  for (let t = 0; t < tris; t++) for (let k = 0; k < 3; k++) facesOf[idx[t * 3 + k]!]!.push(t * 3 + k)

  const newIdx = new Uint32Array(idx.length)
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const col: number[] = []
  for (let v = 0; v < facesOf.length; v++) {
    // Groups: a corner joins the first group whose first face is within the angle.
    const groups: { first: number; corners: number[]; n: V3 }[] = []
    for (const corner of facesOf[v]!) {
      const t = (corner / 3) | 0
      const g = groups.find((gr) => normals[gr.first * 3]! * normals[t * 3]! + normals[gr.first * 3 + 1]! * normals[t * 3 + 1]! + normals[gr.first * 3 + 2]! * normals[t * 3 + 2]! >= cosLimit)
      const w = areas[t]!
      if (g) {
        g.corners.push(corner)
        g.n[0] += normals[t * 3]! * w
        g.n[1] += normals[t * 3 + 1]! * w
        g.n[2] += normals[t * 3 + 2]! * w
      } else groups.push({ first: t, corners: [corner], n: [normals[t * 3]! * w, normals[t * 3 + 1]! * w, normals[t * 3 + 2]! * w] })
    }
    for (const g of groups) {
      const id = pos.length / 3
      pos.push(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!)
      const len = Math.hypot(g.n[0], g.n[1], g.n[2]) || 1
      nor.push(g.n[0] / len, g.n[1] / len, g.n[2] / len)
      if (mesh.uvs) uv.push(mesh.uvs[v * 2]!, mesh.uvs[v * 2 + 1]!)
      if (mesh.colors) col.push(mesh.colors[v * 3]!, mesh.colors[v * 3 + 1]!, mesh.colors[v * 3 + 2]!)
      for (const c of g.corners) newIdx[c] = id
    }
  }
  const { seams: _seams, ...rest } = mesh
  return {
    ...rest,
    positions: new Float32Array(pos),
    normals: new Float32Array(nor),
    ...(mesh.uvs ? { uvs: new Float32Array(uv) } : {}),
    ...(mesh.colors ? { colors: new Float32Array(col) } : {}),
    indices: newIdx,
  }
}

/** Both steps: straighten flat regions, then hard normals across the sharp edges. */
export function hardSurface(mesh: MeshData, options: Partial<StraightenOptions> & { smoothAngle?: number } = {}): { mesh: MeshData; planes: number; moved: number } {
  const r = straightenPlanes(mesh, options)
  return { ...r, mesh: autoSmoothNormals(r.mesh, options.smoothAngle ?? 30) }
}
