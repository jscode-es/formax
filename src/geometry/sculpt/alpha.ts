/**
 * Brush alphas (B9.4), pure TS: a grayscale stamp that shapes each dab (skin pores, scales,
 * cloth weave…). The alpha lies on the dab's tangent plane, covering the brush circle; its value
 * multiplies the falloff. Built-in procedural alphas need no files; images can be loaded too.
 */

export interface BrushAlpha {
  size: number
  /** size × size values 0–1, row by row. */
  data: Float32Array
}

export const ALPHA_KINDS = ['noise', 'dots', 'stripes', 'square', 'crosshatch'] as const
export type AlphaKind = (typeof ALPHA_KINDS)[number]

/** Deterministic hash noise in 0..1. */
function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const fx = x - x0, fy = y - y0
  const s = (t: number) => t * t * (3 - 2 * t)
  const a = hash(x0, y0, seed), b = hash(x0 + 1, y0, seed), c = hash(x0, y0 + 1, seed), d = hash(x0 + 1, y0 + 1, seed)
  return a + (b - a) * s(fx) + (c - a) * s(fy) + (a - b - c + d) * s(fx) * s(fy)
}

/** A built-in alpha. */
export function proceduralAlpha(kind: AlphaKind, size = 128): BrushAlpha {
  const data = new Float32Array(size * size)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = i / size, v = j / size
      let value: number
      switch (kind) {
        case 'noise': {
          // Three octaves of value noise, contrast stretched.
          let n = 0, amp = 0.55, freq = 6
          for (let o = 0; o < 3; o++, amp *= 0.5, freq *= 2) n += valueNoise(u * freq, v * freq, o + 1) * amp
          value = Math.min(1, Math.max(0, (n - 0.25) * 1.6))
          break
        }
        case 'dots': {
          const cu = (u * 6) % 1 - 0.5, cv = (v * 6) % 1 - 0.5
          value = Math.max(0, 1 - Math.hypot(cu, cv) / 0.32)
          break
        }
        case 'stripes':
          value = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 6)
          break
        case 'square':
          value = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) < 0.4 ? 1 : 0
          break
        case 'crosshatch': {
          const a = 0.5 + 0.5 * Math.cos((u + v) * Math.PI * 2 * 5)
          const b = 0.5 + 0.5 * Math.cos((u - v) * Math.PI * 2 * 5)
          value = Math.max(a, b) ** 3
          break
        }
      }
      data[j * size + i] = value
    }
  }
  return { size, data }
}

/** An alpha from RGBA pixels (luminance), resampled to a square. */
export function alphaFromRgba(rgba: Uint8ClampedArray, width: number, height: number, size = 256): BrushAlpha {
  const data = new Float32Array(size * size)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = Math.min(width - 1, Math.floor((i / size) * width))
      const y = Math.min(height - 1, Math.floor((j / size) * height))
      const o = (y * width + x) * 4
      const lum = (0.2126 * rgba[o]! + 0.7152 * rgba[o + 1]! + 0.0722 * rgba[o + 2]!) / 255
      data[j * size + i] = lum * (rgba[o + 3]! / 255)
    }
  }
  return { size, data }
}

/** Alpha at (u, v) in −1..1 across the brush circle (bilinear; 0 outside). */
export function sampleAlpha(a: BrushAlpha, u: number, v: number): number {
  if (u <= -1 || u >= 1 || v <= -1 || v >= 1) return 0
  const x = ((u + 1) / 2) * (a.size - 1), y = ((v + 1) / 2) * (a.size - 1)
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const x1 = Math.min(a.size - 1, x0 + 1), y1 = Math.min(a.size - 1, y0 + 1)
  const fx = x - x0, fy = y - y0
  const d = a.data
  const top = d[y0 * a.size + x0]! * (1 - fx) + d[y0 * a.size + x1]! * fx
  const bottom = d[y1 * a.size + x0]! * (1 - fx) + d[y1 * a.size + x1]! * fx
  return top * (1 - fy) + bottom * fy
}

/** A tangent frame for a normal (stable: avoids the axis the normal is closest to). */
export function tangentFrame(n: readonly number[]): [[number, number, number], [number, number, number]] {
  const helper = Math.abs(n[1]!) < 0.9 ? [0, 1, 0] : [1, 0, 0]
  let t: [number, number, number] = [helper[1]! * n[2]! - helper[2]! * n[1]!, helper[2]! * n[0]! - helper[0]! * n[2]!, helper[0]! * n[1]! - helper[1]! * n[0]!]
  const l = Math.hypot(t[0], t[1], t[2]) || 1
  t = [t[0] / l, t[1] / l, t[2] / l]
  const b: [number, number, number] = [n[1]! * t[2] - n[2]! * t[1], n[2]! * t[0] - n[0]! * t[2], n[0]! * t[1] - n[1]! * t[0]]
  return [t, b]
}
