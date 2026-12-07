/**
 * Mesh quality analysis (B10.5): what breaks 3D printing, baking, booleans and game engines.
 * Pure and read-only; used by Print 3D, the assistant and the agents' tools.
 */
import type { MeshData } from '../mesh/mesh-data'
import { buildTopology } from './topology'

export interface MeshReport {
  triangles: number
  vertices: number
  /** Separate connected pieces. */
  components: number
  /** Pieces with less than 1 % of the triangles (usually AI or scan debris). */
  smallComponents: number
  /** Edges used by one triangle only (holes). */
  openEdges: number
  /** Holes = closed loops of open edges. */
  holes: number
  /** Edges shared by more than two triangles. */
  nonManifoldEdges: number
  /** Zero-area or repeated-vertex triangles. */
  degenerateTriangles: number
  /** Edges whose two triangles disagree on winding (flipped normals). */
  flippedEdges: number
  /** Closed, manifold and consistently oriented: printable as a solid. */
  watertight: boolean
  /** Signed volume (m³ in scene units³); only meaningful when watertight. Negative = inside out. */
  volume: number
  area: number
  size: [number, number, number]
}

export function analyzeMesh(mesh: MeshData): MeshReport {
  const p = mesh.positions
  const idx = mesh.indices
  const triangles = idx.length / 3
  const topo = buildTopology(mesh)
  const w = topo.weld

  let degenerate = 0
  let area = 0
  let volume = 0
  for (let t = 0; t < triangles; t++) {
    const a = idx[t * 3]! * 3
    const b = idx[t * 3 + 1]! * 3
    const c = idx[t * 3 + 2]! * 3
    const ux = p[b]! - p[a]!
    const uy = p[b + 1]! - p[a + 1]!
    const uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!
    const vy = p[c + 1]! - p[a + 1]!
    const vz = p[c + 2]! - p[a + 2]!
    const cx = uy * vz - uz * vy
    const cy = uz * vx - ux * vz
    const cz = ux * vy - uy * vx
    const triArea = Math.hypot(cx, cy, cz) / 2
    const wa = w[idx[t * 3]!]
    const wb = w[idx[t * 3 + 1]!]
    const wc = w[idx[t * 3 + 2]!]
    if (triArea < 1e-14 || wa === wb || wb === wc || wa === wc) degenerate++
    area += triArea
    // Signed volume of the tetrahedron (origin, a, b, c).
    volume += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6
  }

  let open = 0
  let nonManifold = 0
  let flipped = 0
  const boundary = new Map<number, number>() // welded vertex → open edges through it
  for (const [key, tris] of topo.edges) {
    if (tris.length === 1) {
      open++
      const a = Math.floor(key / topo.weldedCount)
      const b = key % topo.weldedCount
      boundary.set(a, (boundary.get(a) ?? 0) + 1)
      boundary.set(b, (boundary.get(b) ?? 0) + 1)
    } else if (tris.length > 2) nonManifold++
    else {
      // Consistent winding: the shared edge runs in opposite directions in the two triangles.
      const a = Math.floor(key / topo.weldedCount)
      const b = key % topo.weldedCount
      if (direction(idx, w, tris[0]!, a, b) === direction(idx, w, tris[1]!, a, b)) flipped++
    }
  }

  // Components (union-find over welded vertices) and their sizes in triangles.
  const parent = new Int32Array(topo.weldedCount)
  for (let i = 0; i < parent.length; i++) parent[i] = i
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!
      x = parent[x]!
    }
    return x
  }
  for (let t = 0; t < triangles; t++) {
    const a = find(w[idx[t * 3]!]!)
    const b = find(w[idx[t * 3 + 1]!]!)
    const c = find(w[idx[t * 3 + 2]!]!)
    parent[b] = a
    parent[find(c)] = find(a)
  }
  const sizes = new Map<number, number>()
  for (let t = 0; t < triangles; t++) {
    const r = find(w[idx[t * 3]!]!)
    sizes.set(r, (sizes.get(r) ?? 0) + 1)
  }
  let small = 0
  for (const s of sizes.values()) if (s < triangles * 0.01) small++

  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, p[i + a]!)
      max[a] = Math.max(max[a]!, p[i + a]!)
    }
  }

  return {
    triangles,
    vertices: topo.weldedCount,
    components: sizes.size,
    smallComponents: small,
    openEdges: open,
    holes: countLoops(boundary, topo),
    nonManifoldEdges: nonManifold,
    degenerateTriangles: degenerate,
    flippedEdges: flipped,
    watertight: open === 0 && nonManifold === 0 && flipped === 0 && triangles > 0,
    volume,
    area,
    size: p.length ? [max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!] : [0, 0, 0],
  }
}

/** 1 when the triangle has the directed edge a→b, −1 for b→a. */
export function direction(idx: Uint32Array, w: Uint32Array, t: number, a: number, b: number): number {
  for (let k = 0; k < 3; k++) {
    const x = w[idx[t * 3 + k]!]
    const y = w[idx[t * 3 + ((k + 1) % 3)]!]
    if (x === a && y === b) return 1
    if (x === b && y === a) return -1
  }
  return 0
}

/** Number of boundary loops: connected components of the open-edge graph. */
function countLoops(boundary: Map<number, number>, topo: ReturnType<typeof buildTopology>): number {
  if (!boundary.size) return 0
  const parent = new Map<number, number>()
  const find = (x: number): number => {
    let r = x
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(x, r)
    return r
  }
  for (const v of boundary.keys()) parent.set(v, v)
  for (const [key, tris] of topo.edges) {
    if (tris.length !== 1) continue
    const a = Math.floor(key / topo.weldedCount)
    const b = key % topo.weldedCount
    parent.set(find(a), find(b))
  }
  const roots = new Set<number>()
  for (const v of boundary.keys()) roots.add(find(v))
  return roots.size
}

/** Where the problems of a mesh are, in its own space (B10.5 view of the errors). */
export interface MeshProblemMarkers {
  /** Edges used by one triangle (holes): xyz pairs. */
  open: Float32Array
  /** Edges shared by more than two triangles: xyz pairs. */
  nonManifold: Float32Array
  /** Edges whose two triangles disagree on winding: xyz pairs. */
  flipped: Float32Array
  /** Centres of zero-area or repeated-vertex triangles: xyz. */
  degenerate: Float32Array
}

/** Problem edges and triangles of `mesh`, the same ones `analyzeMesh` counts. */
export function meshProblemMarkers(mesh: MeshData): MeshProblemMarkers {
  const p = mesh.positions
  const idx = mesh.indices
  const topo = buildTopology(mesh)
  const w = topo.weld
  // Welded vertex → one source vertex (for its position).
  const source = new Int32Array(topo.weldedCount).fill(-1)
  for (let v = 0; v < w.length; v++) if (source[w[v]!] === -1) source[w[v]!] = v
  const open: number[] = []
  const nonManifold: number[] = []
  const flipped: number[] = []
  const push = (out: number[], a: number, b: number) => {
    const sa = source[a]! * 3
    const sb = source[b]! * 3
    out.push(p[sa]!, p[sa + 1]!, p[sa + 2]!, p[sb]!, p[sb + 1]!, p[sb + 2]!)
  }
  for (const [key, tris] of topo.edges) {
    const a = Math.floor(key / topo.weldedCount)
    const b = key % topo.weldedCount
    if (tris.length === 1) push(open, a, b)
    else if (tris.length > 2) push(nonManifold, a, b)
    else if (direction(idx, w, tris[0]!, a, b) === direction(idx, w, tris[1]!, a, b)) push(flipped, a, b)
  }
  const degenerate: number[] = []
  for (let t = 0; t < idx.length / 3; t++) {
    const ia = idx[t * 3]!, ib = idx[t * 3 + 1]!, ic = idx[t * 3 + 2]!
    const a = ia * 3, b = ib * 3, c = ic * 3
    const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!
    const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
    if (area < 1e-14 || w[ia] === w[ib] || w[ib] === w[ic] || w[ia] === w[ic]) {
      degenerate.push((p[a]! + p[b]! + p[c]!) / 3, (p[a + 1]! + p[b + 1]! + p[c + 1]!) / 3, (p[a + 2]! + p[b + 2]! + p[c + 2]!) / 3)
    }
  }
  return { open: Float32Array.from(open), nonManifold: Float32Array.from(nonManifold), flipped: Float32Array.from(flipped), degenerate: Float32Array.from(degenerate) }
}
