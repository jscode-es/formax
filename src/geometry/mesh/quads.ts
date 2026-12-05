/**
 * Quad faces (B10.2) on top of the triangle mesh: `MeshData.quads[t] = 1` says that triangles t
 * and t + 1 are the two halves of one quad (their shared edge is the hidden diagonal). Everything
 * that only needs triangles (viewport, booleans, sculpt…) ignores it; OBJ export writes the quad,
 * and the wireframe hides the diagonal. Pure TS.
 *
 * A flag is only trusted when the pair really is a quad: the two triangles share exactly one edge,
 * walked in opposite directions (same winding). Stale flags after an operation that rebuilt the
 * triangles are therefore harmless, and `quads` of the wrong length is ignored.
 */
import type { MeshData } from './mesh-data'

type QuadSource = Pick<MeshData, 'indices' | 'quads'>

const triCount = (m: QuadSource) => m.indices.length / 3

/** The quad flags if they fit the mesh (one per triangle), else null. */
export function quadFlags(m: QuadSource): Uint8Array | null {
  return m.quads && m.quads.length === triCount(m) ? m.quads : null
}

/**
 * The quad loop (counter-clockwise like its triangles) of the pair starting at triangle `t`, or
 * null when triangles t and t + 1 do not form a quad.
 */
export function quadLoop(indices: Uint32Array, t: number): [number, number, number, number] | null {
  const i = t * 3
  if (i + 5 >= indices.length) return null
  const t1 = [indices[i]!, indices[i + 1]!, indices[i + 2]!]
  const t2 = [indices[i + 3]!, indices[i + 4]!, indices[i + 5]!]
  if (new Set(t1).size < 3 || new Set(t2).size < 3) return null
  const only1 = t1.filter((v) => !t2.includes(v))
  const only2 = t2.filter((v) => !t1.includes(v))
  if (only1.length !== 1 || only2.length !== 1) return null
  const u1 = only1[0]!, u2 = only2[0]!
  // t1 rotated to (u1, x, y); t2 must then be (u2, y, x): the diagonal x–y walked backwards.
  const k1 = t1.indexOf(u1), k2 = t2.indexOf(u2)
  const x = t1[(k1 + 1) % 3]!, y = t1[(k1 + 2) % 3]!
  if (t2[(k2 + 1) % 3] !== y || t2[(k2 + 2) % 3] !== x) return null
  return [u1, x, u2, y]
}

/**
 * Faces as polygons: quads where the flags hold, triangles elsewhere. `sizes[f]` is 3 or 4 and
 * `loops` holds the vertex indices of every face one after another.
 */
export function polygonFaces(m: QuadSource): { loops: Uint32Array; sizes: Uint8Array } {
  const flags = quadFlags(m)
  const n = triCount(m)
  const loops: number[] = []
  const sizes: number[] = []
  const idx = m.indices
  for (let t = 0; t < n; t++) {
    const q = flags?.[t] ? quadLoop(idx, t) : null
    if (q) {
      loops.push(...q)
      sizes.push(4)
      t++ // the second half is part of this quad
    } else {
      loops.push(idx[t * 3]!, idx[t * 3 + 1]!, idx[t * 3 + 2]!)
      sizes.push(3)
    }
  }
  return { loops: Uint32Array.from(loops), sizes: Uint8Array.from(sizes) }
}

/** Number of valid quads. */
export function quadCount(m: QuadSource): number {
  let n = 0
  for (const s of polygonFaces(m).sizes) if (s === 4) n++
  return n
}

/** Unique edges of the polygons (quad diagonals left out), as vertex pairs for line rendering. */
export function polygonEdges(m: QuadSource): Uint32Array {
  const { loops, sizes } = polygonFaces(m)
  const seen = new Set<number>()
  const out: number[] = []
  // Vertex counts stay far below 2^26, so a·2^26 + b is an exact key within 2^53.
  const SHIFT = 2 ** 26
  let o = 0
  for (const size of sizes) {
    for (let k = 0; k < size; k++) {
      const a = loops[o + k]!, b = loops[o + ((k + 1) % size)]!
      const key = a < b ? a * SHIFT + b : b * SHIFT + a
      if (!seen.has(key)) {
        seen.add(key)
        out.push(a, b)
      }
    }
    o += size
  }
  return Uint32Array.from(out)
}
