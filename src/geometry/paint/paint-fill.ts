/**
 * Painting with a texture instead of a flat colour (ADR 0036). Pure (no DOM, no three).
 *  - pattern: a seamless image repeated without end over the surface ("infinite"), projected
 *    triplanar (locked to the object, no UV seams) or through the mesh UVs;
 *  - stamp: one image laid once where the stroke starts, facing the camera (a decal).
 * Built-in patterns are generated from code, tileable by construction (every generator is
 * periodic on the unit square) and grey: they are tinted between two colours when painting.
 * `makeSeamless` turns any image into a tileable one.
 */

export interface FillImage {
  width: number
  height: number
  /** RGBA, row 0 = top. */
  data: Uint8ClampedArray
}

type V3 = [number, number, number]

export type PaintFill =
  | {
      kind: 'pattern'
      image: FillImage
      projection: 'triplanar' | 'uv'
      /** Triplanar: object units per tile. UV: tiles across the 0–1 UV square. */
      scale: number
      /** Radians. */
      rotation: number
      /** Grey patterns are tinted from `tint[0]` (black) to `tint[1]` (white); colour images are used as they are. */
      tint?: [V3, V3] | null
    }
  | {
      kind: 'stamp'
      image: FillImage
      /** Object-space centre, right and up axes (unit, tangent to the surface) and half size. */
      center: V3
      u: V3
      v: V3
      half: number
      tint?: [V3, V3] | null
    }

/** Bilinear sample with wrapping, RGBA 0–255 into `out`; (s, t) in image units of 1 = one tile, t up. */
function sampleWrap(img: FillImage, s: number, t: number, out: number[]): void {
  const x = s * img.width - 0.5
  const y = (1 - t) * img.height - 0.5
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const fx = x - x0, fy = y - y0
  const W = img.width, H = img.height
  const xa = ((x0 % W) + W) % W, xb = (xa + 1) % W, ya = ((y0 % H) + H) % H, yb = (ya + 1) % H
  const d = img.data
  for (let k = 0; k < 4; k++) {
    const top = d[(ya * W + xa) * 4 + k]! * (1 - fx) + d[(ya * W + xb) * 4 + k]! * fx
    const bottom = d[(yb * W + xa) * 4 + k]! * (1 - fx) + d[(yb * W + xb) * 4 + k]! * fx
    out[k] = top * (1 - fy) + bottom * fy
  }
}

function applyTint(out: number[], tint: [V3, V3] | null | undefined): void {
  if (!tint) return
  const g = (out[0]! * 0.299 + out[1]! * 0.587 + out[2]! * 0.114) / 255
  for (let k = 0; k < 3; k++) out[k] = tint[0][k]! + (tint[1][k]! - tint[0][k]!) * g
}

const tmp: number[][] = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]

/**
 * Colour of the fill at a surface point: object-space position `p`, normal `n` (unit) and the
 * texel's UV. Writes RGBA (0–255) to `out`; alpha 0 = nothing to paint there (outside a stamp).
 */
export function sampleFill(fill: PaintFill, p: V3, n: V3, uv: [number, number], out: number[]): void {
  if (fill.kind === 'stamp') {
    const dx = p[0] - fill.center[0], dy = p[1] - fill.center[1], dz = p[2] - fill.center[2]
    const s = (dx * fill.u[0] + dy * fill.u[1] + dz * fill.u[2]) / fill.half
    const t = (dx * fill.v[0] + dy * fill.v[1] + dz * fill.v[2]) / fill.half
    if (s <= -1 || s >= 1 || t <= -1 || t >= 1) {
      out[3] = 0
      return
    }
    // Clamp inside the image (a stamp does not repeat).
    const img = fill.image
    const cs = Math.min(1 - 0.5 / img.width, Math.max(0.5 / img.width, (s + 1) / 2))
    const ct = Math.min(1 - 0.5 / img.height, Math.max(0.5 / img.height, (t + 1) / 2))
    sampleWrap(img, cs, ct, out)
    applyTint(out, fill.tint)
    return
  }
  const cos = Math.cos(fill.rotation), sin = Math.sin(fill.rotation)
  const rot = (a: number, b: number): [number, number] => [a * cos - b * sin, a * sin + b * cos]
  if (fill.projection === 'uv') {
    const [s, t] = rot(uv[0] * fill.scale, uv[1] * fill.scale)
    sampleWrap(fill.image, s, t, out)
    applyTint(out, fill.tint)
    return
  }
  // Triplanar: three planar projections blended by the normal (sharpened so faces read clean).
  const k = 1 / Math.max(1e-9, fill.scale)
  let wx = Math.abs(n[0]) ** 4, wy = Math.abs(n[1]) ** 4, wz = Math.abs(n[2]) ** 4
  const sum = wx + wy + wz || 1
  wx /= sum
  wy /= sum
  wz /= sum
  const planes: [number, number, number][] = [
    [p[2] * k * Math.sign(n[0] || 1), p[1] * k, wx], // X faces: z right, y up
    [p[0] * k, p[2] * k * -Math.sign(n[1] || 1), wy], // Y faces: x right, z up
    [p[0] * k * Math.sign(n[2] || 1), p[1] * k, wz], // Z faces: x right, y up
  ]
  out[0] = out[1] = out[2] = out[3] = 0
  planes.forEach(([a, b, w], i) => {
    if (w < 1e-4) return
    const [s, t] = rot(a, b)
    sampleWrap(fill.image, s, t, tmp[i]!)
    for (let c = 0; c < 4; c++) out[c] = out[c]! + tmp[i]![c]! * w
  })
  applyTint(out, fill.tint)
}

/** True when an image is grey (patterns that are tinted with the brush colours). */
export function isGrey(img: FillImage): boolean {
  const d = img.data
  const step = Math.max(1, Math.floor(d.length / 4 / 4096))
  for (let i = 0; i < d.length; i += 4 * step) if (Math.abs(d[i]! - d[i + 1]!) > 6 || Math.abs(d[i]! - d[i + 2]!) > 6) return false
  return true
}

/**
 * Makes an image tileable: the image blended with a copy shifted by half its size, the copy
 * taking over towards the borders (where its content is continuous across the wrap). The middle
 * keeps the original.
 */
export function makeSeamless(img: FillImage): FillImage {
  const { width: W, height: H, data } = img
  const out = new Uint8ClampedArray(data.length)
  for (let y = 0; y < H; y++) {
    const ty = Math.abs((y + 0.5) / H - 0.5) * 2
    const sy = (y + (H >> 1)) % H
    for (let x = 0; x < W; x++) {
      const tx = Math.abs((x + 0.5) / W - 0.5) * 2
      // 0 in the middle, 1 at the borders, smooth in between.
      const e = Math.max(tx, ty)
      const w = e < 0.5 ? 0 : Math.min(1, (e - 0.5) / 0.5) ** 2 * (3 - 2 * Math.min(1, (e - 0.5) / 0.5))
      const sx = (x + (W >> 1)) % W
      const i = (y * W + x) * 4, j = (sy * W + sx) * 4
      for (let k = 0; k < 4; k++) out[i + k] = data[i + k]! * (1 - w) + data[j + k]! * w
    }
  }
  return { width: W, height: H, data: out }
}

// ── Built-in patterns ────────────────────────────────────────────────────
export const PATTERN_IDS = ['bricks', 'wood', 'stone', 'noise', 'fabric', 'scales', 'hexagons', 'stripes', 'dots', 'checker', 'tiles', 'bark'] as const
export type PatternId = (typeof PATTERN_IDS)[number]

export const PATTERN_SIZE = 256

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
const fract = (v: number) => v - Math.floor(v)
/** A random number in 0..1 for an integer cell. */
const cellRandom = (n: number) => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Periodic value noise: `cells` cells across the unit square, so it tiles. */
function periodicNoise(seed: number, cells: number): (x: number, y: number) => number {
  const r = rng(seed)
  const grid = Float32Array.from({ length: cells * cells }, () => r())
  const at = (i: number, j: number) => grid[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)]!
  return (x, y) => {
    const fx0 = x * cells, fy0 = y * cells
    const i = Math.floor(fx0), j = Math.floor(fy0)
    const fx = smooth(fx0 - i), fy = smooth(fy0 - j)
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * fx
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx
    return a + (b - a) * fy
  }
}

/** Several octaves of periodic noise (each octave doubles the cells, so it still tiles). */
function fbm(seed: number, base: number, octaves = 4): (x: number, y: number) => number {
  const layers = Array.from({ length: octaves }, (_, o) => periodicNoise(seed + o * 101, base << o))
  return (x, y) => {
    let v = 0, amp = 0.5, total = 0
    for (const n of layers) {
      v += n(x, y) * amp
      total += amp
      amp *= 0.5
    }
    return v / total
  }
}

/** Periodic Worley noise: distance to the nearest of `cells`² jittered points (wraps). */
function worley(seed: number, cells: number): (x: number, y: number) => { d1: number; d2: number; id: number } {
  const r = rng(seed)
  const pts = Float32Array.from({ length: cells * cells * 2 }, () => r())
  return (x, y) => {
    const cx = Math.floor(x * cells), cy = Math.floor(y * cells)
    let d1 = 9, d2 = 9, id = 0
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const gx = cx + i, gy = cy + j
        const wx = ((gx % cells) + cells) % cells, wy = ((gy % cells) + cells) % cells
        const k = wy * cells + wx
        const px = (gx + pts[k * 2]!) / cells, py = (gy + pts[k * 2 + 1]!) / cells
        const d = Math.hypot(px - x, py - y) * cells
        if (d < d1) {
          d2 = d1
          d1 = d
          id = k
        } else if (d < d2) d2 = d
      }
    }
    return { d1, d2, id }
  }
}

const GENERATORS: Record<PatternId, () => (x: number, y: number) => number> = {
  bricks: () => {
    const n = fbm(3, 8, 3)
    return (x, y) => {
      const rows = 8, cols = 4
      const ry = y * rows
      const row = Math.floor(ry)
      const rx = x * cols + (row % 2 ? 0.5 : 0)
      const fx = fract(rx), fy = fract(ry)
      const mortar = Math.min(fx, 1 - fx) * 4 < 0.12 || Math.min(fy, 1 - fy) < 0.08
      // The brick index wraps with the columns, so the pattern tiles.
      const brick = 0.55 + 0.25 * cellRandom(row * 131 + (Math.floor(rx) % cols)) + 0.2 * n(x, y)
      return mortar ? 0.12 + 0.1 * n(x, y) : brick
    }
  },
  wood: () => {
    const n = fbm(5, 4, 4)
    return (x, y) => {
      // Rings along y, wobbled by noise; the period of the noise keeps it tileable.
      const v = fract(y * 6 + n(x, y) * 1.6 + 0.15 * Math.sin(x * Math.PI * 2 * 2))
      return 0.35 + 0.45 * smooth(Math.abs(v - 0.5) * 2) + 0.2 * n(x * 1, y * 1)
    }
  },
  stone: () => {
    const w = worley(9, 6)
    const n = fbm(13, 8, 3)
    return (x, y) => {
      const c = w(x, y)
      const edge = smooth((c.d2 - c.d1) * 4)
      const shade = 0.45 + 0.3 * cellRandom(c.id + 1)
      return (shade + 0.15 * n(x, y)) * (0.25 + 0.75 * edge)
    }
  },
  noise: () => fbm(17, 8, 5),
  fabric: () => {
    const n = fbm(19, 16, 2)
    return (x, y) => {
      const k = 24
      const over = (Math.floor(x * k) + Math.floor(y * k)) % 2 === 0
      const thread = over ? Math.sin(fract(y * k) * Math.PI) : Math.sin(fract(x * k) * Math.PI)
      return 0.35 + 0.5 * thread * (over ? 1 : 0.85) + 0.15 * n(x, y)
    }
  },
  scales: () => (x, y) => {
    const rows = 8, cols = 8
    const ry = y * rows
    const row = Math.floor(ry)
    const rx = x * cols + (row % 2 ? 0.5 : 0)
    const fx = fract(rx) - 0.5, fy = fract(ry)
    const d = Math.hypot(fx, fy) // arcs opening upwards
    return d > 0.62 ? 0.25 : 0.35 + 0.6 * smooth(1 - d / 0.62) * (1 - fy * 0.4)
  },
  hexagons: () => (x, y) => {
    // A hexagonal lattice that fits the unit square (an even number of rows, so the offset rows wrap).
    const cols = 4, rows = 8
    let best = 9, second = 9
    for (let j = -1; j <= rows; j++) {
      for (let i = -1; i <= cols; i++) {
        const cx = (i + (j % 2 ? 0.5 : 0)) / cols, cy = (j + 0.5) / rows
        const d = Math.hypot((x - cx) * cols, (y - cy) * rows * 0.5)
        if (d < best) {
          second = best
          best = d
        } else if (d < second) second = d
      }
    }
    return 0.2 + 0.7 * smooth((second - best) * 6)
  },
  stripes: () => (x) => 0.5 + 0.5 * smooth(Math.abs(fract(x * 8) - 0.5) * 4 - 0.5),
  dots: () => (x, y) => {
    const k = 8
    const fx = fract(x * k) - 0.5, fy = fract(y * k) - 0.5
    return Math.hypot(fx, fy) < 0.28 ? 0.9 : 0.15
  },
  checker: () => (x, y) => ((Math.floor(x * 8) + Math.floor(y * 8)) % 2 ? 0.85 : 0.2),
  tiles: () => {
    const n = fbm(23, 8, 3)
    return (x, y) => {
      const k = 4
      const fx = fract(x * k), fy = fract(y * k)
      const grout = Math.min(fx, 1 - fx, fy, 1 - fy) < 0.035
      const cell = cellRandom(Math.floor(x * k) * 31 + Math.floor(y * k) * 7 + 3)
      return grout ? 0.15 : 0.6 + 0.2 * cell + 0.15 * n(x, y)
    }
  },
  bark: () => {
    const n = fbm(29, 4, 5)
    return (x, y) => {
      const v = fract(x * 10 + n(x, y) * 2.2)
      return 0.2 + 0.7 * smooth(Math.abs(v - 0.5) * 2) * (0.6 + 0.4 * n(x * 2, y))
    }
  },
}

const cache = new Map<string, FillImage>()

/** A built-in pattern as a grey RGBA image (cached), tileable. */
export function makePattern(id: PatternId, size = PATTERN_SIZE): FillImage {
  const key = `${id}:${size}`
  const hit = cache.get(key)
  if (hit) return hit
  const f = GENERATORS[id]()
  const data = new Uint8ClampedArray(size * size * 4)
  for (let r = 0; r < size; r++) {
    const y = 1 - (r + 0.5) / size
    for (let c = 0; c < size; c++) {
      const v = Math.round(Math.max(0, Math.min(1, f((c + 0.5) / size, y))) * 255)
      data.set([v, v, v, 255], (r * size + c) * 4)
    }
  }
  const img = { width: size, height: size, data }
  cache.set(key, img)
  return img
}
