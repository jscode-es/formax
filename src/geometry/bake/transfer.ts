/**
 * Texture transfer (ADR 0035): repaints the texture maps of a mesh onto another version of it
 * (remeshed, sculpted, unwrapped again). For every texel of the target's UV layout it finds the
 * matching point of the source surface — along the target normal first (both ways, within
 * `cage`), else the nearest point — and samples the source maps at that point's UV.
 * Normal maps are tangent-space: each sample is taken to object space with the source triangle's
 * frame and written back in the target triangle's frame. Pure; rows can run in parallel workers.
 */
import { computeNormals, type MeshData } from '../mesh/mesh-data'
import { TriangleBVH } from '../spatial/bvh'

export interface SourceMap {
  width: number
  height: number
  /** RGBA, row 0 = top (v = 0): the glTF UV convention every document mesh uses. */
  data: Uint8ClampedArray
  /** Tangent-space normal map (re-oriented instead of copied). */
  normal?: boolean
}

export interface TransferOptions {
  size: number
  /** How far along the target normal the source surface is looked for (scene units). */
  cage: number
  /** Rows [start, end) to fill (whole image by default). */
  rows?: [number, number]
}

export interface TransferResult {
  size: number
  rows: [number, number]
  /** One RGBA image per source map, same keys. */
  maps: Record<string, Uint8ClampedArray>
  /** 1 where a texel belongs to a UV triangle of the target and its source point was found. */
  mask: Uint8Array
  /** Texels found along the normal / by nearest point. */
  rayHits: number
  nearest: number
}

type V3 = [number, number, number]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const vert = (p: Float32Array, i: number): V3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!]

/** Closest point of triangle abc to p, as barycentric weights of b and c (Ericson, RTCD 5.1.5). */
export function closestOnTriangle(p: V3, a: V3, b: V3, c: V3): { u: number; v: number; d2: number } {
  const ab = sub(b, a), ac = sub(c, a)
  const uv = ((): [number, number] => {
    const ap = sub(p, a)
    const d1 = dot(ab, ap), d2 = dot(ac, ap)
    if (d1 <= 0 && d2 <= 0) return [0, 0] // vertex a
    const bp = sub(p, b)
    const d3 = dot(ab, bp), d4 = dot(ac, bp)
    if (d3 >= 0 && d4 <= d3) return [1, 0] // vertex b
    const cp = sub(p, c)
    const d5 = dot(ab, cp), d6 = dot(ac, cp)
    if (d6 >= 0 && d5 <= d6) return [0, 1] // vertex c
    const vc = d1 * d4 - d3 * d2
    if (vc <= 0 && d1 >= 0 && d3 <= 0) return [d1 / (d1 - d3), 0] // edge ab
    const vb = d5 * d2 - d1 * d6
    if (vb <= 0 && d2 >= 0 && d6 <= 0) return [0, d2 / (d2 - d6)] // edge ac
    const va = d3 * d6 - d5 * d4
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      const w = (d4 - d3) / (d4 - d3 + (d5 - d6)) // edge bc
      return [1 - w, w]
    }
    const den = 1 / (va + vb + vc)
    return [vb * den, vc * den] // inside
  })()
  const [u, v] = uv
  const q: V3 = [a[0] + ab[0] * u + ac[0] * v, a[1] + ab[1] * u + ac[1] * v, a[2] + ab[2] * u + ac[2] * v]
  const d = sub(p, q)
  return { u, v, d2: dot(d, d) }
}

/** Tangent and bitangent of a triangle from its positions and UVs (flat, per triangle). */
function frame(p: Float32Array, uv: Float32Array, ia: number, ib: number, ic: number): { t: V3; b: V3 } {
  const e1 = sub(vert(p, ib), vert(p, ia)), e2 = sub(vert(p, ic), vert(p, ia))
  const du1 = uv[ib * 2]! - uv[ia * 2]!, dv1 = uv[ib * 2 + 1]! - uv[ia * 2 + 1]!
  const du2 = uv[ic * 2]! - uv[ia * 2]!, dv2 = uv[ic * 2 + 1]! - uv[ia * 2 + 1]!
  const r = du1 * dv2 - du2 * dv1
  const f = Math.abs(r) < 1e-14 ? 1 : 1 / r
  return {
    t: [f * (dv2 * e1[0] - dv1 * e2[0]), f * (dv2 * e1[1] - dv1 * e2[1]), f * (dv2 * e1[2] - dv1 * e2[2])],
    b: [f * (du1 * e2[0] - du2 * e1[0]), f * (du1 * e2[1] - du2 * e1[1]), f * (du1 * e2[2] - du2 * e1[2])],
  }
}

/** Orthonormal tangent basis around n, keeping the UV handedness of (t, b). */
function basis(n: V3, t: V3, b: V3): { T: V3; B: V3 } {
  const T = norm(sub(t, [n[0] * dot(t, n), n[1] * dot(t, n), n[2] * dot(t, n)]))
  const c = cross(n, T)
  const s = dot(c, b) < 0 ? -1 : 1
  return { T, B: [c[0] * s, c[1] * s, c[2] * s] }
}

/** Bilinear sample with wrapping (RGBA, 0..255). */
function sample(m: SourceMap, u: number, v: number, out: number[]): void {
  const x = u * m.width - 0.5
  const y = v * m.height - 0.5
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const fx = x - x0, fy = y - y0
  const wrap = (i: number, n: number) => ((i % n) + n) % n
  const xa = wrap(x0, m.width), xb = wrap(x0 + 1, m.width), ya = wrap(y0, m.height), yb = wrap(y0 + 1, m.height)
  for (let k = 0; k < 4; k++) {
    const p00 = m.data[(ya * m.width + xa) * 4 + k]!, p10 = m.data[(ya * m.width + xb) * 4 + k]!
    const p01 = m.data[(yb * m.width + xa) * 4 + k]!, p11 = m.data[(yb * m.width + xb) * 4 + k]!
    out[k] = (p00 * (1 - fx) + p10 * fx) * (1 - fy) + (p01 * (1 - fx) + p11 * fx) * fy
  }
}

export function transferMaps(source: MeshData, maps: Record<string, SourceMap>, target: MeshData, options: TransferOptions, onProgress?: (p: number) => void): TransferResult {
  const N = options.size
  const [r0, r1] = options.rows ?? [0, N]
  const tuv = target.uvs
  const suv = source.uvs
  if (!tuv) throw new Error('TRANSFER_NO_TARGET_UV')
  if (!suv) throw new Error('TRANSFER_NO_SOURCE_UV')
  const tp = target.positions, ti = target.indices
  const tn = target.normals ?? computeNormals(target)
  const sp = source.positions, si = source.indices
  const sn = source.normals ?? computeNormals(source)
  const bvh = new TriangleBVH(sp, si)
  const keys = Object.keys(maps)
  const out: Record<string, Uint8ClampedArray> = Object.fromEntries(keys.map((k) => [k, new Uint8ClampedArray(N * N * 4)]))
  const mask = new Uint8Array(N * N)
  const seen = new Uint8Array(N * N)
  let rayHits = 0, nearest = 0
  // Nearest-point search: grows from the cage to the size of the source.
  let ext = 0
  for (let i = 0; i < sp.length; i += 3) ext = Math.max(ext, Math.abs(sp[i]!), Math.abs(sp[i + 1]!), Math.abs(sp[i + 2]!))
  const maxR = Math.max(options.cage, ext * 4)
  const near: number[] = []
  const px: number[] = [0, 0, 0, 0]
  const tris = ti.length / 3

  /** Source triangle and barycentrics of the point matching target point P with normal Nn. */
  const locate = (P: V3, Nn: V3): { tri: number; u: number; v: number } | null => {
    const up = bvh.raycast(P[0], P[1], P[2], Nn[0], Nn[1], Nn[2], 0, options.cage)
    const down = bvh.raycast(P[0], P[1], P[2], -Nn[0], -Nn[1], -Nn[2], 0, options.cage)
    const hit = up && down ? (up.t <= down.t ? up : down) : (up ?? down)
    if (hit) {
      rayHits++
      return hit
    }
    for (let r = Math.max(options.cage, 1e-6); r <= maxR * 2; r *= 2) {
      near.length = 0
      bvh.trianglesNearSphere(P[0], P[1], P[2], r, near)
      let best: { tri: number; u: number; v: number; d2: number } | null = null
      for (const tri of near) {
        const c = closestOnTriangle(P, vert(sp, si[tri * 3]!), vert(sp, si[tri * 3 + 1]!), vert(sp, si[tri * 3 + 2]!))
        if (!best || c.d2 < best.d2) best = { tri, ...c }
      }
      if (best && best.d2 <= r * r) {
        nearest++
        return best
      }
    }
    return null
  }

  for (let t = 0; t < tris; t++) {
    const ia = ti[t * 3]!, ib = ti[t * 3 + 1]!, ic = ti[t * 3 + 2]!
    const ax = tuv[ia * 2]! * N, ay = tuv[ia * 2 + 1]! * N
    const bx = tuv[ib * 2]! * N, by = tuv[ib * 2 + 1]! * N
    const cx = tuv[ic * 2]! * N, cy = tuv[ic * 2 + 1]! * N
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(den) < 1e-12) continue
    const yMin = Math.max(r0, Math.floor(Math.min(ay, by, cy)))
    const yMax = Math.min(r1 - 1, Math.ceil(Math.max(ay, by, cy)))
    if (yMin > yMax) continue
    const xMin = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
    const xMax = Math.min(N - 1, Math.ceil(Math.max(ax, bx, cx)))
    const tf = frame(tp, tuv, ia, ib, ic)
    for (let y = yMin; y <= yMax; y++) {
      for (let x = xMin; x <= xMax; x++) {
        const qx = x + 0.5, qy = y + 0.5
        const w0 = ((by - cy) * (qx - cx) + (cx - bx) * (qy - cy)) / den
        const w1 = ((cy - ay) * (qx - cx) + (ax - cx) * (qy - cy)) / den
        const w2 = 1 - w0 - w1
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue
        const pix = y * N + x
        if (seen[pix]) continue
        seen[pix] = 1
        const P: V3 = [0, 1, 2].map((k) => w0 * tp[ia * 3 + k]! + w1 * tp[ib * 3 + k]! + w2 * tp[ic * 3 + k]!) as V3
        const Nn = norm([0, 1, 2].map((k) => w0 * tn[ia * 3 + k]! + w1 * tn[ib * 3 + k]! + w2 * tn[ic * 3 + k]!) as V3)
        const found = locate(P, Nn)
        if (!found) continue // left out of the mask: dilation fills it from its neighbours
        mask[pix] = 1
        const sa = si[found.tri * 3]!, sb = si[found.tri * 3 + 1]!, sc = si[found.tri * 3 + 2]!
        const s0 = 1 - found.u - found.v
        const u = s0 * suv[sa * 2]! + found.u * suv[sb * 2]! + found.v * suv[sc * 2]!
        const v = s0 * suv[sa * 2 + 1]! + found.u * suv[sb * 2 + 1]! + found.v * suv[sc * 2 + 1]!
        for (const key of keys) {
          const m = maps[key]!
          sample(m, u, v, px)
          const o = out[key]!
          if (m.normal) {
            // Tangent space of the source → object space → tangent space of the target.
            const Sn = norm([0, 1, 2].map((k) => s0 * sn[sa * 3 + k]! + found.u * sn[sb * 3 + k]! + found.v * sn[sc * 3 + k]!) as V3)
            const sf = frame(sp, suv, sa, sb, sc)
            const S = basis(Sn, sf.t, sf.b)
            const tx = (px[0]! / 255) * 2 - 1, ty = (px[1]! / 255) * 2 - 1, tz = (px[2]! / 255) * 2 - 1
            const W = norm([0, 1, 2].map((k) => S.T[k]! * tx + S.B[k]! * ty + Sn[k]! * tz) as V3)
            const D = basis(Nn, tf.t, tf.b)
            o[pix * 4] = (dot(W, D.T) * 0.5 + 0.5) * 255
            o[pix * 4 + 1] = (dot(W, D.B) * 0.5 + 0.5) * 255
            o[pix * 4 + 2] = (Math.max(0, dot(W, Nn)) * 0.5 + 0.5) * 255
            o[pix * 4 + 3] = 255
          } else for (let k = 0; k < 4; k++) o[pix * 4 + k] = px[k]!
        }
      }
    }
    if (onProgress && t % 2000 === 0) onProgress(t / tris)
  }
  return { size: N, rows: [r0, r1], maps: out, mask, rayHits, nearest }
}

/** Copies the rows of `part` into `into` (same size and keys). */
export function mergeTransfer(into: TransferResult, part: TransferResult): void {
  const [a, b] = part.rows
  const N = into.size
  for (const key of Object.keys(into.maps)) into.maps[key]!.set(part.maps[key]!.subarray(a * N * 4, b * N * 4), a * N * 4)
  into.mask.set(part.mask.subarray(a * N, b * N), a * N)
  into.rayHits += part.rayHits
  into.nearest += part.nearest
}
