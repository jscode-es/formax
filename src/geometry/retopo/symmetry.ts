/**
 * Symmetric quad remesh (B10.2): Instant Meshes has no symmetry, so ForMax remeshes one half and
 * mirrors it. These are the pure steps around the remesher:
 *   1. `halfSpaceBox` — a closed box covering x ≥ 0, to cut the mesh with a Manifold intersection;
 *   2. (Instant Meshes remeshes the closed half: body + flat cap on the plane);
 *   3. `mirrorHalf` — drops the cap, snaps the seam onto x = 0, mirrors the half and welds the
 *      seam, keeping quads as quads.
 */
import { computeBounds, computeNormals, type MeshData } from '../mesh/mesh-data'
import { polygonFaces } from '../mesh/quads'

/** Closed box from x = 0 to past the mesh on +X, larger than the mesh on Y and Z. */
export function halfSpaceBox(mesh: Pick<MeshData, 'positions'>): MeshData {
  const { min, max } = computeBounds({ positions: mesh.positions, indices: new Uint32Array() })
  const pad = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-3)
  const x0 = 0, x1 = Math.max(max[0], 0) + pad
  const y0 = min[1] - pad, y1 = max[1] + pad, z0 = min[2] - pad, z1 = max[2] + pad
  // prettier-ignore
  const positions = Float32Array.from([
    x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0,
    x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1,
  ])
  // Counter-clockwise from outside.
  // prettier-ignore
  const indices = Uint32Array.from([
    0, 2, 1, 0, 3, 2, // -Z
    4, 5, 6, 4, 6, 7, // +Z
    0, 1, 5, 0, 5, 4, // -Y
    3, 7, 6, 3, 6, 2, // +Y
    0, 4, 7, 0, 7, 3, // -X (the cutting plane)
    1, 2, 6, 1, 6, 5, // +X
  ])
  return { positions, indices }
}

/** Mean edge length of the polygons (quads without their diagonal). */
function meanEdge(positions: Float32Array, loops: Uint32Array, sizes: Uint8Array): number {
  let sum = 0, n = 0, o = 0
  for (const size of sizes) {
    for (let k = 0; k < size; k++) {
      const a = loops[o + k]! * 3, b = loops[o + ((k + 1) % size)]! * 3
      sum += Math.hypot(positions[a]! - positions[b]!, positions[a + 1]! - positions[b + 1]!, positions[a + 2]! - positions[b + 2]!)
      n++
    }
    o += size
  }
  return n ? sum / n : 0
}

/**
 * Builds the full mesh from a remeshed closed half (x ≥ 0). `tolerance` (default: a third of the
 * mean edge) decides what counts as "on the plane": those vertices are snapped to x = 0 and shared
 * by both sides; polygons lying entirely on the plane and facing −X are the cap and are dropped.
 */
export function mirrorHalf(half: Pick<MeshData, 'positions' | 'indices' | 'quads'>, tolerance?: number): MeshData {
  const { loops, sizes } = polygonFaces(half)
  const src = half.positions
  const tol = tolerance ?? meanEdge(src, loops, sizes) / 3
  const onPlane = (v: number) => Math.abs(src[v * 3]!) <= tol

  // 1. Keep every polygon but the cap.
  const kept: number[][] = []
  let o = 0
  for (const size of sizes) {
    const poly = Array.from(loops.subarray(o, o + size))
    o += size
    if (poly.every(onPlane)) {
      // Newell normal: the cap faces −X (outwards from the half).
      let nx = 0
      for (let k = 0; k < size; k++) {
        const a = poly[k]! * 3, b = poly[(k + 1) % size]! * 3
        nx += (src[a + 1]! - src[b + 1]!) * (src[a + 2]! + src[b + 2]!)
      }
      if (nx < 0) continue
    }
    kept.push(poly)
  }

  // 2. Vertices of the right side (only those still used), the seam snapped onto the plane.
  const remap = new Map<number, number>()
  const pos: number[] = []
  const seam: boolean[] = []
  for (const poly of kept) {
    for (const v of poly) {
      if (remap.has(v)) continue
      remap.set(v, pos.length / 3)
      const plane = onPlane(v)
      pos.push(plane ? 0 : src[v * 3]!, src[v * 3 + 1]!, src[v * 3 + 2]!)
      seam.push(plane)
    }
  }
  // 3. Mirrored vertices; seam vertices are shared (that is the weld).
  const right = pos.length / 3
  const mirrorOf = new Int32Array(right)
  for (let i = 0; i < right; i++) {
    if (seam[i]) mirrorOf[i] = i
    else {
      mirrorOf[i] = pos.length / 3
      pos.push(-pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!)
    }
  }

  // 4. Faces: each kept polygon, then its mirror with the winding reversed (it is reflected).
  const indices: number[] = []
  const quads: number[] = []
  const emit = (poly: number[]) => {
    if (poly.length === 4) {
      indices.push(poly[0]!, poly[1]!, poly[2]!, poly[0]!, poly[2]!, poly[3]!)
      quads.push(1, 0)
    } else {
      indices.push(poly[0]!, poly[1]!, poly[2]!)
      quads.push(0)
    }
  }
  for (const poly of kept) {
    const r = poly.map((v) => remap.get(v)!)
    emit(r)
    // A polygon with all its vertices on the seam would come back on itself: keep one copy.
    if (r.every((v) => seam[v])) continue
    emit(r.map((v) => mirrorOf[v]!).reverse())
  }
  const out: MeshData = { positions: Float32Array.from(pos), indices: Uint32Array.from(indices), quads: Uint8Array.from(quads) }
  return { ...out, normals: computeNormals(out) }
}
