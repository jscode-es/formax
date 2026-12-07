import { edgeFaces, edgeKey, parseEdge, type EditMesh } from './edit-mesh'
import { connectVertices } from './edit-ops'
import { TriangleBVH } from '../spatial/bvh'

/**
 * Interactive knife (B5.5): cuts a mesh along a line drawn on screen. `m` is the column-major
 * model-view-projection matrix of the object and `path` the drawn points in NDC (-1..1).
 * Every edge of a front-facing face that the line crosses gets a new vertex (placed with
 * perspective-correct interpolation), and faces are split between consecutive crossings.
 * With `view` (the camera in object space: `eye` for perspective, `dir` for orthographic), edges
 * hidden behind other parts of the mesh are left alone, like the knife in Blender.
 */
export function knifeCut(
  e: EditMesh,
  m: ArrayLike<number>,
  path: readonly (readonly [number, number])[],
  view?: { eye?: readonly [number, number, number]; dir?: readonly [number, number, number] },
): { mesh: EditMesh; edges: string[] } {
  if (path.length < 2) return { mesh: e, edges: [] }
  const p = e.positions
  const n = p.length / 3
  const sx = new Float64Array(n)
  const sy = new Float64Array(n)
  const sw = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const x = p[i * 3]!, y = p[i * 3 + 1]!, z = p[i * 3 + 2]!
    const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!
    sw[i] = w
    if (w <= 1e-9) continue
    sx[i] = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w
    sy[i] = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w
  }
  const front = e.faces.map((loop) => {
    if (loop.some((v) => sw[v]! <= 1e-9)) return false
    let area = 0
    loop.forEach((v, i) => {
      const w = loop[(i + 1) % loop.length]!
      area += sx[v]! * sy[w]! - sx[w]! * sy[v]!
    })
    return area > 0
  })

  type Hit = { key: string; a: number; b: number; u: number; order: number }
  const hits: Hit[] = []
  for (const [key, faces] of edgeFaces(e)) {
    if (!faces.some((f) => front[f])) continue
    const [a, b] = parseEdge(key)
    if (sw[a]! <= 1e-9 || sw[b]! <= 1e-9) continue
    let best: Hit | null = null
    for (let i = 0; i + 1 < path.length; i++) {
      const [px, py] = path[i]!, [qx, qy] = path[i + 1]!
      const rx = qx - px, ry = qy - py
      const ex = sx[b]! - sx[a]!, ey = sy[b]! - sy[a]!
      const den = rx * ey - ry * ex
      if (Math.abs(den) < 1e-12) continue
      const ax = sx[a]! - px, ay = sy[a]! - py
      const s = (ax * ey - ay * ex) / den
      const t = (ax * ry - ay * rx) / den
      if (s < 0 || s > 1 || t < 0 || t > 1) continue
      // Screen-space t to the 3D parameter along a→b (perspective-correct).
      const u = t / sw[b]! / ((1 - t) / sw[a]! + t / sw[b]!)
      const order = i + s
      if (!best || order < best.order) best = { key, a, b, u, order }
    }
    if (best) hits.push(best)
  }
  const visible = view ? occlusionTest(e, view) : null
  const shown = visible ? hits.filter((h) => visible(h.a, h.b, h.u)) : hits
  if (shown.length < 2) return { mesh: e, edges: [] }
  hits.splice(0, hits.length, ...shown)
  hits.sort((x, y) => x.order - y.order)

  const positions = e.positions.slice()
  const split = new Map<string, { v: number; a: number; u: number }>()
  const sequence: number[] = []
  for (const h of hits) {
    let v: number
    if (h.u < 0.01) v = h.a
    else if (h.u > 0.99) v = h.b
    else {
      v = positions.length / 3
      for (let k = 0; k < 3; k++) positions.push(p[h.a * 3 + k]! + (p[h.b * 3 + k]! - p[h.a * 3 + k]!) * h.u)
      split.set(h.key, { v, a: h.a, u: h.u })
    }
    if (sequence[sequence.length - 1] !== v) sequence.push(v)
  }

  const faces: number[][] = []
  const faceUvs: number[][] = []
  e.faces.forEach((loop, f) => {
    const uvs = e.faceUvs[f] ?? []
    const out: number[] = []
    const outUv: number[] = []
    loop.forEach((v, i) => {
      const j = (i + 1) % loop.length
      out.push(v)
      outUv.push(uvs[i * 2] ?? 0, uvs[i * 2 + 1] ?? 0)
      const s = split.get(edgeKey(v, loop[j]!))
      if (!s) return
      const t = s.a === v ? s.u : 1 - s.u
      out.push(s.v)
      outUv.push((uvs[i * 2] ?? 0) + ((uvs[j * 2] ?? 0) - (uvs[i * 2] ?? 0)) * t, (uvs[i * 2 + 1] ?? 0) + ((uvs[j * 2 + 1] ?? 0) - (uvs[i * 2 + 1] ?? 0)) * t)
    })
    faces.push(out)
    faceUvs.push(outUv)
  })
  return connectVertices({ positions, faces, faceUvs }, sequence)
}

/** Is the point at `u` along edge a→b seen from the camera (nothing of the mesh in front of it)? */
function occlusionTest(e: EditMesh, view: { eye?: readonly [number, number, number]; dir?: readonly [number, number, number] }) {
  const p = e.positions
  const tris: number[] = []
  for (const loop of e.faces) for (let i = 1; i + 1 < loop.length; i++) tris.push(loop[0]!, loop[i]!, loop[i + 1]!)
  const bvh = new TriangleBVH(Float32Array.from(p), Uint32Array.from(tris))
  let min = Infinity, max = -Infinity
  for (let i = 0; i < p.length; i++) {
    min = Math.min(min, p[i]!)
    max = Math.max(max, p[i]!)
  }
  const size = Math.max(1e-9, max - min)
  return (a: number, b: number, u: number): boolean => {
    const x = p[a * 3]! + (p[b * 3]! - p[a * 3]!) * u
    const y = p[a * 3 + 1]! + (p[b * 3 + 1]! - p[a * 3 + 1]!) * u
    const z = p[a * 3 + 2]! + (p[b * 3 + 2]! - p[a * 3 + 2]!) * u
    let ox: number, oy: number, oz: number
    if (view.eye) [ox, oy, oz] = view.eye
    else {
      const d = view.dir ?? [0, 0, -1]
      const l = Math.hypot(d[0], d[1], d[2]) || 1
      ox = x - (d[0] / l) * size * 4
      oy = y - (d[1] / l) * size * 4
      oz = z - (d[2] / l) * size * 4
    }
    const dx = x - ox, dy = y - oy, dz = z - oz
    const dist = Math.hypot(dx, dy, dz)
    if (dist < 1e-12) return true
    // Stop short of the point: the faces that share the edge touch it at `dist`.
    const hit = bvh.raycast(ox, oy, oz, dx / dist, dy / dist, dz / dist, 1e-9, dist - size * 1e-4, true)
    return !hit
  }
}
