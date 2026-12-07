/**
 * Brush tips (B8.4): grey-level stamps (1 = full paint) a dab is shaped by, like Photoshop's
 * brush tips. Pure: the built-in tips are generated from code (seeded, so they are the same on
 * every run) and custom ones come from an image.
 */

export interface BrushTip {
  /** Width and height in texels (square). */
  size: number
  /** Row 0 = top of the stamp. */
  data: Float32Array
}

export const TIP_SIZE = 128

/** Built-in tip generators (ids are stored in brush presets). */
export const TIP_IDS = ['airbrush', 'chalk', 'flat', 'bristles', 'fan', 'splatter', 'spray', 'grass', 'leaf', 'grunge', 'square', 'stipple'] as const
export type TipId = (typeof TIP_IDS)[number]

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

/** Fills a tip from f(x, y) with x, y in −1..1 (y up). */
function field(f: (x: number, y: number) => number, size = TIP_SIZE): BrushTip {
  const data = new Float32Array(size * size)
  for (let r = 0; r < size; r++) {
    const y = 1 - ((r + 0.5) / size) * 2
    for (let c = 0; c < size; c++) {
      const x = ((c + 0.5) / size) * 2 - 1
      data[r * size + c] = Math.max(0, Math.min(1, f(x, y)))
    }
  }
  return { size, data }
}

/** Smooth value noise in 0..1 (a few octaves). */
function noise2(seed: number): (x: number, y: number) => number {
  const r = rng(seed)
  const N = 32
  const grid = Float32Array.from({ length: N * N }, () => r())
  const at = (i: number, j: number) => grid[(((j % N) + N) % N) * N + (((i % N) + N) % N)]!
  const one = (x: number, y: number) => {
    const i = Math.floor(x), j = Math.floor(y)
    const fx = smooth(x - i), fy = smooth(y - j)
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * fx
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx
    return a + (b - a) * fy
  }
  return (x, y) => {
    let v = 0, amp = 0.5, freq = 4, total = 0
    for (let o = 0; o < 4; o++) {
      v += one(x * freq + 7 * o, y * freq + 3 * o) * amp
      total += amp
      amp *= 0.5
      freq *= 2
    }
    return v / total
  }
}

const disc = (x: number, y: number, soft = 0.15) => 1 - smooth((Math.hypot(x, y) - (1 - soft)) / soft)

export function makeTip(id: TipId): BrushTip {
  switch (id) {
    case 'airbrush':
      return field((x, y) => Math.exp(-(x * x + y * y) * 4) * disc(x, y, 0.3))
    case 'chalk': {
      const n = noise2(11)
      return field((x, y) => (n((x + 1) * 2, (y + 1) * 2) > 0.42 ? 1 : 0.15) * disc(x, y, 0.25))
    }
    case 'square':
      return field((x, y) => 1 - smooth((Math.max(Math.abs(x), Math.abs(y)) - 0.85) / 0.15))
    case 'flat': {
      // A flat brush seen from its side: wide and thin, with streaks.
      const r = rng(3)
      const streak = Float32Array.from({ length: 64 }, () => 0.6 + r() * 0.4)
      return field((x, y) => (1 - smooth((Math.abs(y) - 0.25) / 0.1)) * (1 - smooth((Math.abs(x) - 0.85) / 0.15)) * streak[Math.min(63, Math.floor(((x + 1) / 2) * 64))]!)
    }
    case 'bristles':
    case 'fan': {
      const r = rng(id === 'fan' ? 5 : 7)
      const count = id === 'fan' ? 26 : 40
      const hairs = Array.from({ length: count }, (_, k) => {
        const t = k / (count - 1)
        return id === 'fan'
          ? { angle: (t - 0.5) * 1.6 + (r() - 0.5) * 0.05, width: 0.025 + r() * 0.02, length: 0.75 + r() * 0.25, strength: 0.5 + r() * 0.5 }
          : { x: (r() * 2 - 1) * 0.8, width: 0.02 + r() * 0.03, length: 0.5 + r() * 0.45, strength: 0.4 + r() * 0.6 }
      })
      return field((x, y) => {
        let v = 0
        for (const h of hairs) {
          if ('angle' in h) {
            // Hairs fanning out from the bottom centre.
            const px = x, py = y + 1
            const ca = Math.cos(h.angle!), sa = Math.sin(h.angle!)
            const along = px * sa + py * ca
            const across = px * ca - py * sa
            if (along < 0 || along > h.length * 2) continue
            v = Math.max(v, h.strength * (1 - smooth(Math.abs(across) / h.width)) * (1 - smooth((along - h.length * 1.6) / 0.4)))
          } else {
            if (Math.abs(y) > h.length) continue
            v = Math.max(v, h.strength * (1 - smooth(Math.abs(x - h.x!) / h.width)) * (1 - smooth((Math.abs(y) - h.length + 0.15) / 0.15)))
          }
        }
        return v
      })
    }
    case 'splatter': {
      const r = rng(13)
      const drops = Array.from({ length: 22 }, () => {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.8
        return { x: Math.cos(a) * d, y: Math.sin(a) * d, s: 0.04 + r() * r() * 0.22 }
      })
      return field((x, y) => Math.max(0, ...drops.map((p) => 1 - smooth((Math.hypot(x - p.x, y - p.y) - p.s) / 0.03))))
    }
    case 'spray': {
      const r = rng(17)
      const size = TIP_SIZE
      const data = new Float32Array(size * size)
      for (let k = 0; k < 900; k++) {
        const a = r() * Math.PI * 2, d = Math.abs(r() + r() - 1) // denser in the middle
        const c = Math.floor(((Math.cos(a) * d + 1) / 2) * (size - 1)), row = Math.floor(((1 - Math.sin(a) * d) / 2) * (size - 1))
        data[row * size + c] = Math.max(data[row * size + c]!, 0.5 + r() * 0.5)
      }
      return { size, data }
    }
    case 'stipple': {
      const r = rng(19)
      const dots = Array.from({ length: 60 }, () => {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.9
        return { x: Math.cos(a) * d, y: Math.sin(a) * d, s: 0.03 + r() * 0.03 }
      })
      return field((x, y) => Math.max(0, ...dots.map((p) => 1 - smooth((Math.hypot(x - p.x, y - p.y) - p.s) / 0.02))))
    }
    case 'grass': {
      const r = rng(23)
      const blades = Array.from({ length: 7 }, () => ({ x: (r() * 2 - 1) * 0.6, bend: (r() * 2 - 1) * 0.5, height: 0.9 + r() * 1, width: 0.06 + r() * 0.05 }))
      return field((x, y) => {
        let v = 0
        const t0 = (y + 1) / 2 // 0 at the bottom
        for (const b of blades) {
          const t = t0 / (b.height / 2)
          if (t > 1) continue
          const cx = b.x + b.bend * t * t
          const w = b.width * (1 - t)
          v = Math.max(v, 1 - smooth((Math.abs(x - cx) - w) / 0.02))
        }
        return v
      })
    }
    case 'leaf':
      return field((x, y) => {
        // Two arcs meeting at the tips, along y, with a darker vein.
        const half = 0.55 * Math.sqrt(Math.max(0, 1 - y * y))
        const inside = 1 - smooth((Math.abs(x) - half) / 0.03)
        const vein = Math.abs(x) < 0.025 ? 0.55 : 1
        return inside * vein * (y > -0.95 ? 1 : 0)
      })
    case 'grunge': {
      const n = noise2(29)
      return field((x, y) => {
        const v = n((x + 1) * 1.5, (y + 1) * 1.5)
        return smooth((v - 0.38) / 0.25) * disc(x, y, 0.35)
      })
    }
  }
}

const cache = new Map<string, BrushTip>()
export function builtinTip(id: string): BrushTip | null {
  if (!(TIP_IDS as readonly string[]).includes(id)) return null
  let tip = cache.get(id)
  if (!tip) {
    tip = makeTip(id as TipId)
    cache.set(id, tip)
  }
  return tip
}

/** Value of the tip at u, v in 0..1 (u right, v up), bilinear; 0 outside. */
export function sampleTip(tip: BrushTip, u: number, v: number): number {
  if (u < 0 || u > 1 || v < 0 || v > 1) return 0
  const s = tip.size
  const x = u * s - 0.5, y = (1 - v) * s - 0.5
  const x0 = Math.max(0, Math.min(s - 1, Math.floor(x))), y0 = Math.max(0, Math.min(s - 1, Math.floor(y)))
  const x1 = Math.min(s - 1, x0 + 1), y1 = Math.min(s - 1, y0 + 1)
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0))
  const d = tip.data
  const a = d[y0 * s + x0]! + (d[y0 * s + x1]! - d[y0 * s + x0]!) * fx
  const b = d[y1 * s + x0]! + (d[y1 * s + x1]! - d[y1 * s + x0]!) * fx
  return a + (b - a) * fy
}

/**
 * A tip from an image (RGBA, any size): images with transparency use their alpha; opaque ones
 * use darkness (black = paint, like Photoshop). Resampled to `size` square, centred.
 */
export function tipFromImage(rgba: Uint8ClampedArray, width: number, height: number, size = TIP_SIZE): BrushTip {
  let transparent = false
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i]! < 250) {
      transparent = true
      break
    }
  }
  const side = Math.max(width, height)
  const ox = (side - width) / 2, oy = (side - height) / 2
  const data = new Float32Array(size * size)
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const sx = Math.floor(((c + 0.5) / size) * side - ox), sy = Math.floor(((r + 0.5) / size) * side - oy)
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue
      const i = (sy * width + sx) * 4
      const lum = (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!) / 255
      data[r * size + c] = transparent ? rgba[i + 3]! / 255 : 1 - lum
    }
  }
  return { size, data }
}

/** Tip as 8-bit grey (for saving) and back. */
export const tipToBytes = (tip: BrushTip): Uint8Array => Uint8Array.from(tip.data, (v) => Math.round(v * 255))
export const tipFromBytes = (bytes: Uint8Array, size: number): BrushTip => ({ size, data: Float32Array.from(bytes, (v) => v / 255) })
