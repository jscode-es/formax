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

/**
 * Bevel of the selected edges by `width`, with `segments` rows across each strip.
 * Each face slides its corners at the bevel ends along its non-selected edges; every
 * beveled edge becomes a strip, and the small holes left at corners / chain ends are
 * filled. With more than one segment the strip is rounded: its rows follow a quadratic
 * curve whose control point is the original edge, and the faces around the strip get
 * the same new vertices on their shared edges (no T-junctions; corner patches stay flat
 * n-gons). Only manifold edges (two faces) are beveled. Returns the strip faces.
 */
export function bevelEdges(e: EditMesh, edgeKeys: readonly string[], width: number, segments = 1): { mesh: EditMesh; faces: number[] } {
  const adjacency = edgeFaces(e)
  const sel = new Set(edgeKeys.filter((k) => (adjacency.get(k)?.length ?? 0) === 2))
  if (!sel.size || !(width > 0)) return { mesh: e, faces: [] }
  const ends = new Set<number>()
  for (const k of sel) for (const v of parseEdge(k)) ends.add(v)

  const original = e.positions.length / 3
  const positions = e.positions.slice()
  /** Original vertex each new vertex comes from (to round the corner patches around it). */
  const origin = new Map<number, number>()
  const add = (p: Vec3, from = -1) => {
    positions.push(p[0], p[1], p[2])
    const id = positions.length / 3 - 1
    if (from >= 0) origin.set(id, from)
    return id
  }
  /** Point at `width` from v towards u (never past 45% of the edge, so slides cannot cross). */
  const towards = (v: number, u: number) => {
    const pv = vertex(e, v), pu = vertex(e, u)
    const len = Math.hypot(pu[0] - pv[0], pu[1] - pv[1], pu[2] - pv[2]) || 1
    const t = Math.min(width, len * 0.45) / len
    return { p: [pv[0] + (pu[0] - pv[0]) * t, pv[1] + (pu[1] - pv[1]) * t, pv[2] + (pu[2] - pv[2]) * t] as Vec3, t }
  }

  // Pass 1: shared slide vertices "v moved towards u" along non-selected edges.
  const slides = new Map<string, number>()
  e.faces.forEach((loop) => {
    const n = loop.length
    loop.forEach((v, i) => {
      if (!ends.has(v)) return
      const u = loop[(i - 1 + n) % n]!, w = loop[(i + 1) % n]!
      const sIn = sel.has(edgeKey(u, v)), sOut = sel.has(edgeKey(v, w))
      const along = sOut && !sIn ? u : sIn && !sOut ? w : -1
      if (along >= 0 && !slides.has(`${v}>${along}`)) slides.set(`${v}>${along}`, add(towards(v, along).p, v))
    })
  })

  // Pass 2: rebuild every face, remembering which vertex each face uses for a bevel end.
  const corner = new Map<string, number>()
  const faces: number[][] = []
  const faceUvs: number[][] = []
  e.faces.forEach((loop, f) => {
    const n = loop.length
    const uvs = e.faceUvs[f] ?? []
    const uvAt = (i: number): [number, number] => [uvs[i * 2] ?? 0, uvs[i * 2 + 1] ?? 0]
    const uvTowards = (i: number, j: number, t: number) => {
      const a = uvAt(i), b = uvAt(j)
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    }
    const out: number[] = []
    const outUv: number[] = []
    const push = (v: number, uv: number[]) => {
      if (out[out.length - 1] === v) return
      out.push(v)
      outUv.push(...uv)
    }
    loop.forEach((v, i) => {
      const iu = (i - 1 + n) % n, iw = (i + 1) % n
      const u = loop[iu]!, w = loop[iw]!
      if (!ends.has(v)) return push(v, uvAt(i))
      const sIn = sel.has(edgeKey(u, v)), sOut = sel.has(edgeKey(v, w))
      if (sIn && sOut) {
        // Corner between two beveled edges: offset into the face.
        const a = towards(v, u), b = towards(v, w), pv = vertex(e, v)
        const id = add([a.p[0] + b.p[0] - pv[0], a.p[1] + b.p[1] - pv[1], a.p[2] + b.p[2] - pv[2]], v)
        const base = uvAt(i), ua = uvTowards(i, iu, a.t), ub = uvTowards(i, iw, b.t)
        corner.set(`${f}:${v}`, id)
        return push(id, [ua[0]! + ub[0]! - base[0], ua[1]! + ub[1]! - base[1]])
      }
      if (sOut || sIn) {
        const along = sOut ? u : w
        const id = slides.get(`${v}>${along}`)!
        corner.set(`${f}:${v}`, id)
        return push(id, uvTowards(i, sOut ? iu : iw, towards(v, along).t))
      }
      // Face touching the bevel end through non-selected edges only: v becomes the slides on its two edges.
      const sU = slides.get(`${v}>${u}`), sW = slides.get(`${v}>${w}`)
      push(sU ?? v, sU !== undefined ? uvTowards(i, iu, towards(v, u).t) : uvAt(i))
      push(sW ?? v, sW !== undefined ? uvTowards(i, iw, towards(v, w).t) : uvAt(i))
    })
    if (out.length > 1 && out[0] === out[out.length - 1]) {
      out.pop()
      outUv.splice(-2, 2)
    }
    faces.push(out)
    faceUvs.push(outUv)
  })

  // Strips: one quad per beveled edge, wound against both neighbours.
  const strips: number[] = []
  const stripEdges = new Map<number, [number, number]>()
  for (const k of sel) {
    const [f1, f2] = adjacency.get(k)!
    const loop = e.faces[f1!]!
    const i = loop.findIndex((v, idx) => edgeKey(v, loop[(idx + 1) % loop.length]!) === k)
    const x = loop[i]!, y = loop[(i + 1) % loop.length]!
    const x1 = corner.get(`${f1}:${x}`), y1 = corner.get(`${f1}:${y}`), x2 = corner.get(`${f2}:${x}`), y2 = corner.get(`${f2}:${y}`)
    if ([x1, y1, x2, y2].some((v) => v === undefined)) continue
    strips.push(faces.length)
    stripEdges.set(faces.length, [x, y])
    faces.push([y1!, x1!, x2!, y2!])
    faceUvs.push(WALL_UV)
  }

  // Fill the small holes the bevel opened (boundary loops that contain new vertices).
  const directed = new Set<string>()
  for (const loop of faces) loop.forEach((v, i) => directed.add(`${v}>${loop[(i + 1) % loop.length]}`))
  const next = new Map<number, number>()
  for (const loop of faces) {
    loop.forEach((v, i) => {
      const w = loop[(i + 1) % loop.length]!
      if (!directed.has(`${w}>${v}`)) next.set(w, v) // hole edge, walked in the opposite direction
    })
  }
  const done = new Set<number>()
  const corners = new Map<number, number>()
  for (const start of next.keys()) {
    if (done.has(start)) continue
    const ring: number[] = []
    let cur: number | undefined = start
    while (cur !== undefined && !done.has(cur) && ring.length <= 8) {
      ring.push(cur)
      done.add(cur)
      cur = next.get(cur)
    }
    if (cur === start && ring.length >= 3 && ring.some((v) => v >= original)) {
      // A corner patch: every vertex comes from the same original vertex (rounded with segments).
      const from = new Set(ring.map((v) => (v >= original ? origin.get(v) : v)))
      if (from.size === 1 && !from.has(undefined)) corners.set(faces.length, [...from][0]!)
      faces.push(ring)
      faceUvs.push(new Array(ring.length * 2).fill(0))
    }
  }

  const rows = Math.max(1, Math.min(32, Math.round(segments) || 1))
  if (rows === 1) return { mesh: compactVertices({ positions, faces, faceUvs }), faces: strips }
  return roundStrips(positions, faces, faceUvs, strips, stripEdges, rows, corners)
}

/**
 * Splits each strip [y1, x1, x2, y2] into `rows` quads across its width. The new points on
 * x1→x2 and y1→y2 follow a quadratic curve with the original edge vertex as control point,
 * and are also inserted into every other face that uses those edges.
 */
function roundStrips(
  positions: number[],
  faces: number[][],
  faceUvs: number[][],
  strips: number[],
  stripEdges: Map<number, [number, number]>,
  rows: number,
  corners: ReadonlyMap<number, number> = new Map(),
): { mesh: EditMesh; faces: number[] } {
  const p = (v: number): Vec3 => [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!]
  /** Interior points from a to b (a < b in the key, listed from a), shared by every face. */
  const inner = new Map<string, number[]>()
  const pointsOn = (a: number, b: number, control: Vec3): number[] => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`
    let pts = inner.get(key)
    if (!pts) {
      const [lo, hi] = a < b ? [a, b] : [b, a]
      const pa = p(lo), pb = p(hi)
      pts = []
      for (let i = 1; i < rows; i++) {
        const t = i / rows, s = 1 - t
        positions.push(
          s * s * pa[0] + 2 * s * t * control[0] + t * t * pb[0],
          s * s * pa[1] + 2 * s * t * control[1] + t * t * pb[1],
          s * s * pa[2] + 2 * s * t * control[2] + t * t * pb[2],
        )
        pts.push(positions.length / 3 - 1)
      }
      inner.set(key, pts)
    }
    return a < b ? pts : pts.slice().reverse()
  }

  const stripSet = new Set(strips)
  const rowsOf = new Map<number, { xs: number[]; ys: number[] }>()
  for (const f of strips) {
    const [y1, x1, x2, y2] = faces[f]! as [number, number, number, number]
    const [x, y] = stripEdges.get(f)!
    rowsOf.set(f, { xs: [x1, ...pointsOn(x1, x2, p(x)), x2], ys: [y1, ...pointsOn(y1, y2, p(y)), y2] })
  }

  const outFaces: number[][] = []
  const outUvs: number[][] = []
  const newStrips: number[] = []
  faces.forEach((loop, f) => {
    const rowSet = rowsOf.get(f)
    if (rowSet && stripSet.has(f)) {
      const { xs, ys } = rowSet
      for (let i = 0; i < rows; i++) {
        newStrips.push(outFaces.length)
        outFaces.push([ys[i]!, xs[i]!, xs[i + 1]!, ys[i + 1]!])
        const v0 = i / rows, v1 = (i + 1) / rows
        outUvs.push([0, v0, 1, v0, 1, v1, 0, v1])
      }
      return
    }
    // Any other face: insert the shared points on edges it walks.
    const uvs = faceUvs[f] ?? []
    const out: number[] = []
    const outUv: number[] = []
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length]!
      out.push(a)
      outUv.push(uvs[i * 2] ?? 0, uvs[i * 2 + 1] ?? 0)
      const key = a < b ? `${a}_${b}` : `${b}_${a}`
      const pts = inner.get(key)
      if (!pts) return
      const ordered = a < b ? pts : pts.slice().reverse()
      const j = (i + 1) % loop.length
      ordered.forEach((v, k) => {
        const t = (k + 1) / rows
        out.push(v)
        outUv.push((uvs[i * 2] ?? 0) + ((uvs[j * 2] ?? 0) - (uvs[i * 2] ?? 0)) * t, (uvs[i * 2 + 1] ?? 0) + ((uvs[j * 2 + 1] ?? 0) - (uvs[i * 2 + 1] ?? 0)) * t)
      })
    })
    const corner = corners.get(f)
    if (corner !== undefined) return roundCorner(out, p(corner))
    outFaces.push(out)
    outUvs.push(outUv)
  })
  return { mesh: compactVertices({ positions, faces: outFaces, faceUvs: outUvs }), faces: newStrips }

  /**
   * A corner patch as rings of quads and a fan, bulging towards the original corner like the
   * centre of a quadratic triangle patch whose edge controls sit on that corner (2/3 of the way
   * from the patch centroid to it).
   */
  function roundCorner(loop: number[], corner: Vec3): void {
    const n = loop.length
    const c: Vec3 = [0, 0, 0]
    for (const v of loop) for (let k = 0; k < 3; k++) c[k] = c[k]! + positions[v * 3 + k]! / n
    const pull: Vec3 = [corner[0] - c[0], corner[1] - c[1], corner[2] - c[2]]
    const tip: Vec3 = [c[0] + (pull[0] * 2) / 3, c[1] + (pull[1] * 2) / 3, c[2] + (pull[2] * 2) / 3]
    const center = positions.length / 3
    positions.push(...tip)
    let prev = loop
    for (let j = 1; j < rows; j++) {
      const t = j / rows
      const ring = loop.map((v) => {
        const b = p(v)
        // Quadratic from the border point to the tip, its control pushed towards the corner.
        const ctl = [0, 1, 2].map((k) => (b[k]! + tip[k]!) / 2 + pull[k]! / 3)
        positions.push(...[0, 1, 2].map((k) => (1 - t) * (1 - t) * b[k]! + 2 * t * (1 - t) * ctl[k]! + t * t * tip[k]!))
        return positions.length / 3 - 1
      })
      for (let i = 0; i < n; i++) {
        outFaces.push([prev[i]!, prev[(i + 1) % n]!, ring[(i + 1) % n]!, ring[i]!])
        outUvs.push(new Array(8).fill(0))
      }
      prev = ring
    }
    for (let i = 0; i < n; i++) {
      outFaces.push([prev[i]!, prev[(i + 1) % n]!, center])
      outUvs.push(new Array(6).fill(0))
    }
  }
}

/**
 * Knife (connect vertices): cuts faces between consecutive selected vertices that share
 * a face (and are not already joined by an edge). Returns the new edges.
 */
export function connectVertices(e: EditMesh, verts: readonly number[]): { mesh: EditMesh; edges: string[] } {
  let faces = e.faces.slice()
  let faceUvs = e.faceUvs.slice()
  const cuts: string[] = []
  for (let s = 0; s + 1 < verts.length; s++) {
    const a = verts[s]!, b = verts[s + 1]!
    const f = faces.findIndex((loop) => {
      const ia = loop.indexOf(a), ib = loop.indexOf(b)
      if (ia < 0 || ib < 0) return false
      const d = Math.abs(ia - ib)
      return d !== 1 && d !== loop.length - 1
    })
    if (f < 0) continue
    const loop = faces[f]!
    const uvs = faceUvs[f] ?? []
    const ia = loop.indexOf(a), ib = loop.indexOf(b)
    const part = (from: number, to: number) => {
      const idx: number[] = []
      for (let i = from; ; i = (i + 1) % loop.length) {
        idx.push(i)
        if (i === to) break
      }
      return idx
    }
    const p1 = part(ia, ib), p2 = part(ib, ia)
    faces = faces.slice()
    faceUvs = faceUvs.slice()
    faces[f] = p1.map((i) => loop[i]!)
    faceUvs[f] = p1.flatMap((i) => [uvs[i * 2] ?? 0, uvs[i * 2 + 1] ?? 0])
    faces.push(p2.map((i) => loop[i]!))
    faceUvs.push(p2.flatMap((i) => [uvs[i * 2] ?? 0, uvs[i * 2 + 1] ?? 0]))
    cuts.push(edgeKey(a, b))
  }
  return { mesh: { positions: e.positions, faces, faceUvs }, edges: cuts }
}
