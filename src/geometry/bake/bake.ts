/**
 * Texture baking (B7.3): projects a detailed mesh onto a simpler one with UVs.
 * - normal: the high mesh's normal in the low mesh's tangent space (glTF convention: +Y up in the image);
 * - ao: ambient occlusion from cosine-weighted hemisphere rays against the high mesh;
 * - height: how far the high surface is above (or below) the low one along its normal.
 * For each texel of the low mesh's UV layout a ray runs along its normal (from `cage` outside to
 * `cage` inside) to find the high surface. Pure; rows can be baked in parallel and merged.
 */
import { computeNormals, type MeshData } from '../mesh/mesh-data'
import { TriangleBVH } from '../spatial/bvh'

export interface BakeOptions {
  size: number
  normal: boolean
  ao: boolean
  height?: boolean
  /** Max distance between the low and the high surface (scene units). */
  cage: number
  aoSamples: number
  aoDistance: number
  /** Rows [start, end) to bake (whole image by default). */
  rows?: [number, number]
}

export interface BakeResult {
  size: number
  rows: [number, number]
  /** RGBA, only the requested rows are filled. */
  normal?: Uint8ClampedArray
  ao?: Uint8ClampedArray
  /** Signed offset of the high surface along the low normal, per texel (scene units). */
  height?: Float32Array
  /** 1 where a texel belongs to a UV triangle. */
  mask: Uint8Array
  /** Texels whose ray found the high surface. */
  hits: number
  texels: number
}

/** Deterministic per-texel random numbers (no Math.random: results must not depend on workers). */
function hash(n: number): number {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

const norm3 = (v: number[]) => {
  const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1
  return [v[0]! / l, v[1]! / l, v[2]! / l]
}

export function bakeMaps(low: MeshData, high: MeshData, options: BakeOptions, onProgress?: (p: number) => void): BakeResult {
  const N = options.size
  const [r0, r1] = options.rows ?? [0, N]
  const uv = low.uvs
  if (!uv) throw new Error('BAKE_NO_UV')
  const lp = low.positions
  const li = low.indices
  const ln = low.normals ?? computeNormals(low)
  const hn = high.normals ?? computeNormals(high)
  const bvh = new TriangleBVH(high.positions, high.indices)
  const normal = options.normal ? new Uint8ClampedArray(N * N * 4) : undefined
  const ao = options.ao ? new Uint8ClampedArray(N * N * 4) : undefined
  const height = options.height ? new Float32Array(N * N) : undefined
  const mask = new Uint8Array(N * N)
  let hits = 0
  let texels = 0
  const tris = li.length / 3

  for (let t = 0; t < tris; t++) {
    const ia = li[t * 3]!, ib = li[t * 3 + 1]!, ic = li[t * 3 + 2]!
    // UV → pixel space (glTF UVs: row 0 = top = v 0).
    const ax = uv[ia * 2]! * N, ay = uv[ia * 2 + 1]! * N
    const bx = uv[ib * 2]! * N, by = uv[ib * 2 + 1]! * N
    const cx = uv[ic * 2]! * N, cy = uv[ic * 2 + 1]! * N
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(den) < 1e-12) continue
    const yMin = Math.max(r0, Math.floor(Math.min(ay, by, cy)))
    const yMax = Math.min(r1 - 1, Math.ceil(Math.max(ay, by, cy)))
    if (yMin > yMax) continue
    const xMin = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
    const xMax = Math.min(N - 1, Math.ceil(Math.max(ax, bx, cx)))

    // Tangent frame of the triangle (from positions and UVs).
    const e1 = [lp[ib * 3]! - lp[ia * 3]!, lp[ib * 3 + 1]! - lp[ia * 3 + 1]!, lp[ib * 3 + 2]! - lp[ia * 3 + 2]!]
    const e2 = [lp[ic * 3]! - lp[ia * 3]!, lp[ic * 3 + 1]! - lp[ia * 3 + 1]!, lp[ic * 3 + 2]! - lp[ia * 3 + 2]!]
    const du1 = uv[ib * 2]! - uv[ia * 2]!, dv1 = uv[ib * 2 + 1]! - uv[ia * 2 + 1]!
    const du2 = uv[ic * 2]! - uv[ia * 2]!, dv2 = uv[ic * 2 + 1]! - uv[ia * 2 + 1]!
    const r = du1 * dv2 - du2 * dv1
    const f = Math.abs(r) < 1e-14 ? 1 : 1 / r
    const tan = [f * (dv2 * e1[0]! - dv1 * e2[0]!), f * (dv2 * e1[1]! - dv1 * e2[1]!), f * (dv2 * e1[2]! - dv1 * e2[2]!)]
    const bit = [f * (du1 * e2[0]! - du2 * e1[0]!), f * (du1 * e2[1]! - du2 * e1[1]!), f * (du1 * e2[2]! - du2 * e1[2]!)]

    for (let y = yMin; y <= yMax; y++) {
      for (let x = xMin; x <= xMax; x++) {
        const px = x + 0.5
        const py = y + 0.5
        const w0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
        const w1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
        const w2 = 1 - w0 - w1
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue
        const pix = y * N + x
        if (mask[pix]) continue
        mask[pix] = 1
        texels++
        // Surface point and smooth normal of the low mesh.
        const P = [0, 1, 2].map((a) => w0 * lp[ia * 3 + a]! + w1 * lp[ib * 3 + a]! + w2 * lp[ic * 3 + a]!)
        const Nn = norm3([0, 1, 2].map((a) => w0 * ln[ia * 3 + a]! + w1 * ln[ib * 3 + a]! + w2 * ln[ic * 3 + a]!))
        // Ray from outside the cage inwards, along the normal.
        const hit = bvh.raycast(P[0]! + Nn[0]! * options.cage, P[1]! + Nn[1]! * options.cage, P[2]! + Nn[2]! * options.cage, -Nn[0]!, -Nn[1]!, -Nn[2]!, 0, options.cage * 2)
        let H = P
        let Hn = Nn
        if (hit) {
          hits++
          const hw0 = 1 - hit.u - hit.v
          const ha = high.indices[hit.tri * 3]!, hb = high.indices[hit.tri * 3 + 1]!, hc = high.indices[hit.tri * 3 + 2]!
          Hn = norm3([0, 1, 2].map((a) => hw0 * hn[ha * 3 + a]! + hit.u * hn[hb * 3 + a]! + hit.v * hn[hc * 3 + a]!))
          const o = options.cage - hit.t
          H = [P[0]! + Nn[0]! * o, P[1]! + Nn[1]! * o, P[2]! + Nn[2]! * o]
          if (height) height[pix] = o
        }
        if (normal) {
          // Gram–Schmidt tangent against the interpolated normal; bitangent keeps the UV handedness.
          const dt = tan[0]! * Nn[0]! + tan[1]! * Nn[1]! + tan[2]! * Nn[2]!
          const T = norm3([tan[0]! - Nn[0]! * dt, tan[1]! - Nn[1]! * dt, tan[2]! - Nn[2]! * dt])
          const c = [Nn[1]! * T[2]! - Nn[2]! * T[1]!, Nn[2]! * T[0]! - Nn[0]! * T[2]!, Nn[0]! * T[1]! - Nn[1]! * T[0]!]
          const handed = c[0]! * bit[0]! + c[1]! * bit[1]! + c[2]! * bit[2]! < 0 ? -1 : 1
          const B = [c[0]! * handed, c[1]! * handed, c[2]! * handed]
          const tx = Hn[0]! * T[0]! + Hn[1]! * T[1]! + Hn[2]! * T[2]!
          const ty = Hn[0]! * B[0]! + Hn[1]! * B[1]! + Hn[2]! * B[2]!
          const tz = Hn[0]! * Nn[0]! + Hn[1]! * Nn[1]! + Hn[2]! * Nn[2]!
          normal[pix * 4] = (tx * 0.5 + 0.5) * 255
          // glTF: green is "up" in the image, which is -v with glTF UVs (v grows downwards).
          normal[pix * 4 + 1] = (-ty * 0.5 + 0.5) * 255
          normal[pix * 4 + 2] = (Math.max(0, tz) * 0.5 + 0.5) * 255
          normal[pix * 4 + 3] = 255
        }
        if (ao) {
          // Cosine-weighted hemisphere around the surface normal.
          const up = Math.abs(Hn[1]!) < 0.9 ? [0, 1, 0] : [1, 0, 0]
          const T = norm3([up[1]! * Hn[2]! - up[2]! * Hn[1]!, up[2]! * Hn[0]! - up[0]! * Hn[2]!, up[0]! * Hn[1]! - up[1]! * Hn[0]!])
          const B = [Hn[1]! * T[2]! - Hn[2]! * T[1]!, Hn[2]! * T[0]! - Hn[0]! * T[2]!, Hn[0]! * T[1]! - Hn[1]! * T[0]!]
          const eps = Math.max(options.aoDistance, options.cage) * 1e-3
          const ox = H[0]! + Hn[0]! * eps, oy = H[1]! + Hn[1]! * eps, oz = H[2]! + Hn[2]! * eps
          let occluded = 0
          for (let s = 0; s < options.aoSamples; s++) {
            const r1 = hash(pix * 977 + s * 131 + 1)
            const r2 = hash(pix * 613 + s * 71 + 7)
            const rad = Math.sqrt(r1)
            const phi = 2 * Math.PI * r2
            const lx = rad * Math.cos(phi), ly = rad * Math.sin(phi), lz = Math.sqrt(1 - r1)
            const dx = T[0]! * lx + B[0]! * ly + Hn[0]! * lz
            const dy = T[1]! * lx + B[1]! * ly + Hn[1]! * lz
            const dz = T[2]! * lx + B[2]! * ly + Hn[2]! * lz
            if (bvh.raycast(ox, oy, oz, dx, dy, dz, 0, options.aoDistance, true)) occluded++
          }
          const v = 255 * (1 - occluded / Math.max(1, options.aoSamples))
          ao[pix * 4] = v
          ao[pix * 4 + 1] = v
          ao[pix * 4 + 2] = v
          ao[pix * 4 + 3] = 255
        }
      }
    }
    if (onProgress && t % 2000 === 0) onProgress(t / tris)
  }
  return { size: N, rows: [r0, r1], normal, ao, ...(height ? { height } : {}), mask, hits, texels }
}

/** Copies the baked rows of `part` into `into` (same size). */
export function mergeBake(into: BakeResult, part: BakeResult): void {
  const N = into.size
  const [a, b] = part.rows
  const from = a * N
  const to = b * N
  into.mask.set(part.mask.subarray(from, to), from)
  if (into.normal && part.normal) into.normal.set(part.normal.subarray(from * 4, to * 4), from * 4)
  if (into.ao && part.ao) into.ao.set(part.ao.subarray(from * 4, to * 4), from * 4)
  if (into.height && part.height) into.height.set(part.height.subarray(from, to), from)
  into.hits += part.hits
  into.texels += part.texels
}

/**
 * Grows the islands by `pixels` into the empty texels (average of filled neighbours), so texture
 * filtering and mipmaps do not bleed the background into the seams. Empty areas end opaque.
 */
export function dilate(rgba: Uint8ClampedArray, mask: Uint8Array, size: number, pixels: number, background: [number, number, number]): void {
  let filled = mask.slice()
  for (let pass = 0; pass < pixels; pass++) {
    const next = filled.slice()
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x
        if (filled[i]) continue
        let r = 0, g = 0, b = 0, n = 0
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx, yy = y + dy
            if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue
            const j = yy * size + xx
            if (!filled[j]) continue
            r += rgba[j * 4]!
            g += rgba[j * 4 + 1]!
            b += rgba[j * 4 + 2]!
            n++
          }
        }
        if (!n) continue
        rgba[i * 4] = r / n
        rgba[i * 4 + 1] = g / n
        rgba[i * 4 + 2] = b / n
        rgba[i * 4 + 3] = 255
        next[i] = 1
      }
    }
    filled = next
  }
  for (let i = 0; i < size * size; i++) {
    if (filled[i]) continue
    rgba[i * 4] = background[0]
    rgba[i * 4 + 1] = background[1]
    rgba[i * 4 + 2] = background[2]
    rgba[i * 4 + 3] = 255
  }
}

/**
 * Height texels as a grey image: mid grey = on the low surface, white = the furthest point above
 * it, black = as far below (symmetric, so 0.5 stays "no displacement"). `range` is that distance.
 */
export function heightToRgba(height: Float32Array, mask: Uint8Array): { rgba: Uint8ClampedArray; range: number } {
  let range = 0
  for (let i = 0; i < height.length; i++) if (mask[i]) range = Math.max(range, Math.abs(height[i]!))
  const rgba = new Uint8ClampedArray(height.length * 4)
  for (let i = 0; i < height.length; i++) {
    const v = range > 0 ? (0.5 + height[i]! / (2 * range)) * 255 : 128
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = v
    rgba[i * 4 + 3] = 255
  }
  return { rgba, range }
}
