import { edgeFaces, edgeKey, faceCenter, faceNormal, parseEdge, vertex, type EditMesh, type Vec3 } from './edit-mesh'

/** Pure editing operations on EditMesh. Each returns a new mesh (and the ids to select next). */

export function translateVertices(e: EditMesh, verts: readonly number[], delta: Vec3): EditMesh {
  const positions = e.positions.slice()
  for (const v of new Set(verts)) {
    positions[v * 3] = positions[v * 3]! + delta[0]
    positions[v * 3 + 1] = positions[v * 3 + 1]! + delta[1]
    positions[v * 3 + 2] = positions[v * 3 + 2]! + delta[2]
  }
  return { ...e, positions }
}

const lerpUv = (uvs: number[], k: number, center: [number, number], t: number) => [
  uvs[k * 2]! + (center[0] - uvs[k * 2]!) * t,
  uvs[k * 2 + 1]! + (center[1] - uvs[k * 2 + 1]!) * t,
]
const uvCenter = (uvs: number[]): [number, number] => {
  let u = 0, v = 0
  for (let i = 0; i < uvs.length; i += 2) {
    u += uvs[i]!
    v += uvs[i + 1]!
  }
  const n = uvs.length / 2 || 1
  return [u / n, v / n]
}
const WALL_UV = [0, 0, 1, 0, 1, 1, 0, 1]

/**
 * Extrudes a region of faces along its average normal. Boundary edges of the region
 * get side quads. Returns the moved (top) faces as the new selection.
 */
export function extrudeFaces(e: EditMesh, faceIds: readonly number[], distance: number): { mesh: EditMesh; faces: number[] } {
  const region = new Set(faceIds.filter((f) => e.faces[f]))
  if (!region.size) return { mesh: e, faces: [] }

  const n: Vec3 = [0, 0, 0]
  for (const f of region) {
    const fn = faceNormal(e, f)
    n[0] += fn[0]
    n[1] += fn[1]
    n[2] += fn[2]
  }
  const len = Math.hypot(...n) || 1
  const offset: Vec3 = [(n[0] / len) * distance, (n[1] / len) * distance, (n[2] / len) * distance]

  const positions = e.positions.slice()
  const dup = new Map<number, number>()
  const copyOf = (v: number) => {
    let d = dup.get(v)
    if (d === undefined) {
      d = positions.length / 3
      const p = vertex(e, v)
      positions.push(p[0] + offset[0], p[1] + offset[1], p[2] + offset[2])
      dup.set(v, d)
    }
    return d
  }

  const faces = e.faces.map((loop, f) => (region.has(f) ? loop.map(copyOf) : loop))
  const faceUvs = e.faceUvs.slice()

  // Side walls on boundary edges (edges used by exactly one face of the region).
  const count = new Map<string, number>()
  for (const f of region) {
    const loop = e.faces[f]!
    loop.forEach((a, i) => {
      const k = edgeKey(a, loop[(i + 1) % loop.length]!)
      count.set(k, (count.get(k) ?? 0) + 1)
    })
  }
  for (const f of region) {
    const loop = e.faces[f]!
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length]!
      if (count.get(edgeKey(a, b)) !== 1) return
      faces.push([a, b, copyOf(b), copyOf(a)])
      faceUvs.push(WALL_UV)
    })
  }
  return { mesh: { positions, faces, faceUvs }, faces: [...region] }
}

/** Insets each face individually (`amount` 0..1 towards its centre). Returns the inner faces. */
export function insetFaces(e: EditMesh, faceIds: readonly number[], amount: number): { mesh: EditMesh; faces: number[] } {
  const t = Math.min(0.99, Math.max(0.01, amount))
  const positions = e.positions.slice()
  const faces = e.faces.slice()
  const faceUvs = e.faceUvs.slice()
  const inner: number[] = []

  for (const f of new Set(faceIds)) {
    const loop = e.faces[f]
    if (!loop) continue
    const c = faceCenter(e, f)
    const uvs = e.faceUvs[f] ?? []
    const uvC = uvCenter(uvs)
    const ring = loop.map((v) => {
      const p = vertex(e, v)
      positions.push(p[0] + (c[0] - p[0]) * t, p[1] + (c[1] - p[1]) * t, p[2] + (c[2] - p[2]) * t)
      return positions.length / 3 - 1
    })
    const innerUvs = loop.flatMap((_, k) => lerpUv(uvs, k, uvC, t))
    faces[f] = ring
    faceUvs[f] = innerUvs
    inner.push(f)
    loop.forEach((o, i) => {
      const j = (i + 1) % loop.length
      faces.push([o, loop[j]!, ring[j]!, ring[i]!])
      faceUvs.push([uvs[i * 2] ?? 0, uvs[i * 2 + 1] ?? 0, uvs[j * 2] ?? 0, uvs[j * 2 + 1] ?? 0, innerUvs[j * 2]!, innerUvs[j * 2 + 1]!, innerUvs[i * 2]!, innerUvs[i * 2 + 1]!])
    })
  }
  return { mesh: { positions, faces, faceUvs }, faces: inner }
}

/** Removes vertices no face uses and reindexes faces. */
export function compactVertices(e: EditMesh): EditMesh {
  const used = new Map<number, number>()
  const positions: number[] = []
  const faces = e.faces.map((loop) =>
    loop.map((v) => {
      let n = used.get(v)
      if (n === undefined) {
        n = positions.length / 3
        positions.push(...vertex(e, v))
        used.set(v, n)
      }
      return n
    }),
  )
  return { positions, faces, faceUvs: e.faceUvs }
}

export function deleteFaces(e: EditMesh, faceIds: readonly number[]): EditMesh {
  const drop = new Set(faceIds)
  return compactVertices({
    positions: e.positions,
    faces: e.faces.filter((_, f) => !drop.has(f)),
    faceUvs: e.faceUvs.filter((_, f) => !drop.has(f)),
  })
}

/** Deletes faces touching any of the vertices. */
export function deleteVertices(e: EditMesh, verts: readonly number[]): EditMesh {
  const set = new Set(verts)
  return deleteFaces(e, e.faces.map((loop, f) => (loop.some((v) => set.has(v)) ? f : -1)).filter((f) => f >= 0))
}

/**
 * Loop cut: splits the ring of quads crossing `edge` (key "a_b") through the middle.
 * Stops at non-quads or open borders. Returns the new edge keys along the cut.
 */
export function loopCut(e: EditMesh, edge: string): { mesh: EditMesh; edges: string[] } {
  const adjacency = edgeFaces(e)
  const ring: { face: number; at: number }[] = [] // `at`: index in loop where the crossed edge starts
  const visited = new Set<number>()

  const walk = (startEdge: string, fromFace: number | null) => {
    let current = startEdge
    let prev = fromFace
    for (;;) {
      const next = (adjacency.get(current) ?? []).find((f) => f !== prev && !visited.has(f))
      if (next === undefined || e.faces[next]!.length !== 4) return
      const loop = e.faces[next]!
      const [a, b] = parseEdge(current)
      const at = loop.findIndex((v, i) => edgeKey(v, loop[(i + 1) % 4]!) === edgeKey(a, b))
      if (at < 0) return
      visited.add(next)
      ring.push({ face: next, at })
      current = edgeKey(loop[(at + 2) % 4]!, loop[(at + 3) % 4]!)
      prev = next
    }
  }
  const first = (adjacency.get(edge) ?? [])
  walk(edge, null)
  if (first.length > 1 && !visited.has(first[1]!)) walk(edge, first[0]!)
  if (!ring.length) return { mesh: e, edges: [] }

  const positions = e.positions.slice()
  const mids = new Map<string, number>()
  const mid = (a: number, b: number) => {
    const k = edgeKey(a, b)
    let m = mids.get(k)
    if (m === undefined) {
      const pa = vertex(e, a), pb = vertex(e, b)
      positions.push((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2)
      m = positions.length / 3 - 1
      mids.set(k, m)
    }
    return m
  }

  const faces = e.faces.slice()
  const faceUvs = e.faceUvs.slice()
  const cutEdges: string[] = []
  for (const { face, at } of ring) {
    const l = e.faces[face]!
    const uv = e.faceUvs[face] ?? new Array(8).fill(0)
    const i0 = at, i1 = (at + 1) % 4, i2 = (at + 2) % 4, i3 = (at + 3) % 4
    const m01 = mid(l[i0]!, l[i1]!), m23 = mid(l[i2]!, l[i3]!)
    const u = (i: number) => [uv[i * 2]!, uv[i * 2 + 1]!]
    const um = (i: number, j: number) => [(uv[i * 2]! + uv[j * 2]!) / 2, (uv[i * 2 + 1]! + uv[j * 2 + 1]!) / 2]
    faces[face] = [l[i0]!, m01, m23, l[i3]!]
    faceUvs[face] = [...u(i0), ...um(i0, i1), ...um(i2, i3), ...u(i3)]
    faces.push([m01, l[i1]!, l[i2]!, m23])
    faceUvs.push([...um(i0, i1), ...u(i1), ...u(i2), ...um(i2, i3)])
    cutEdges.push(edgeKey(m01, m23))
  }
  return { mesh: { positions, faces, faceUvs }, edges: cutEdges }
}
