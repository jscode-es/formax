/**
 * Image preparation for image → 3D (pure, no DOM): quality checks and framing.
 * Works on RGBA pixels. The foreground is the alpha channel when the image has transparency;
 * otherwise everything that differs from the background colour estimated on the border.
 */
export interface RgbaImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export type PrepIssue = 'lowResolution' | 'blurry' | 'touchesEdge' | 'busyBackground' | 'severalObjects' | 'noObject' | 'tooSmall'

export interface PrepReport {
  width: number
  height: number
  hasAlpha: boolean
  /** Foreground box in pixels (null = nothing found). */
  box: Box | null
  /** Sharpness: variance of the Laplacian on a ≤512 px grey copy (higher = sharper). */
  sharpness: number
  /** Separate foreground pieces bigger than 2 % of the foreground. */
  pieces: number
  /** Border colour (sRGB 0–255) used as background when the image has no transparency. */
  background: [number, number, number]
  issues: PrepIssue[]
}

const MIN_SIDE = 768
const BLUR_THRESHOLD = 60
const BG_DISTANCE = 40

/** Downscaled copy (nearest neighbour) so the checks cost the same for any photo size. */
function shrink(img: RgbaImage, maxSide: number): RgbaImage {
  const s = Math.min(1, maxSide / Math.max(img.width, img.height))
  if (s === 1) return img
  const w = Math.max(1, Math.round(img.width * s))
  const h = Math.max(1, Math.round(img.height * s))
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor(y / s))
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x / s))
      const si = (sy * img.width + sx) * 4
      data.set(img.data.subarray(si, si + 4), (y * w + x) * 4)
    }
  }
  return { width: w, height: h, data }
}

function borderStats(img: RgbaImage): { mean: [number, number, number]; spread: number } {
  const { width: w, height: h, data } = img
  const px: number[] = []
  const take = (x: number, y: number) => px.push((y * w + x) * 4)
  for (let x = 0; x < w; x++) {
    take(x, 0)
    take(x, h - 1)
  }
  for (let y = 1; y < h - 1; y++) {
    take(0, y)
    take(w - 1, y)
  }
  const mean: [number, number, number] = [0, 0, 0]
  for (const i of px) for (let c = 0; c < 3; c++) mean[c]! += data[i + c]!
  for (let c = 0; c < 3; c++) mean[c]! /= px.length
  let spread = 0
  for (const i of px) spread += Math.hypot(data[i]! - mean[0], data[i + 1]! - mean[1], data[i + 2]! - mean[2])
  return { mean, spread: spread / px.length }
}

/** Foreground mask (1 = object). */
export function foregroundMask(img: RgbaImage, hasAlpha: boolean, background: [number, number, number]): Uint8Array {
  const n = img.width * img.height
  const mask = new Uint8Array(n)
  const d = img.data
  for (let p = 0; p < n; p++) {
    const i = p * 4
    if (hasAlpha) mask[p] = d[i + 3]! > 127 ? 1 : 0
    else mask[p] = Math.hypot(d[i]! - background[0], d[i + 1]! - background[1], d[i + 2]! - background[2]) > BG_DISTANCE ? 1 : 0
  }
  return mask
}

function maskBox(mask: Uint8Array, w: number, h: number): Box | null {
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (mask[y * w + x]) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** Connected pieces (4-neighbour) larger than `minFraction` of the foreground. */
function countPieces(mask: Uint8Array, w: number, h: number, minFraction: number): number {
  const seen = new Uint8Array(mask.length)
  let total = 0
  for (const m of mask) total += m
  const sizes: number[] = []
  const stack: number[] = []
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue
    let size = 0
    stack.push(s)
    seen[s] = 1
    while (stack.length) {
      const p = stack.pop()!
      size++
      const x = p % w
      const y = (p - x) / w
      const visit = (q: number) => {
        if (mask[q] && !seen[q]) {
          seen[q] = 1
          stack.push(q)
        }
      }
      if (x > 0) visit(p - 1)
      if (x < w - 1) visit(p + 1)
      if (y > 0) visit(p - w)
      if (y < h - 1) visit(p + w)
    }
    sizes.push(size)
  }
  return sizes.filter((s) => s >= total * minFraction).length
}

function laplacianVariance(img: RgbaImage): number {
  const { width: w, height: h, data } = img
  if (w < 3 || h < 3) return 0
  const g = new Float32Array(w * h)
  for (let p = 0; p < w * h; p++) g[p] = 0.299 * data[p * 4]! + 0.587 * data[p * 4 + 1]! + 0.114 * data[p * 4 + 2]!
  let sum = 0
  let sum2 = 0
  let n = 0
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x
      const v = g[p - 1]! + g[p + 1]! + g[p - w]! + g[p + w]! - 4 * g[p]!
      sum += v
      sum2 += v * v
      n++
    }
  const mean = sum / n
  return sum2 / n - mean * mean
}

/** Checks an image before generating: resolution, sharpness, where the object is, background, pieces. */
export function analyzeImage(full: RgbaImage): PrepReport {
  const img = shrink(full, 512)
  const scale = full.width / img.width
  let hasAlpha = false
  for (let i = 3; i < img.data.length; i += 4)
    if (img.data[i]! < 250) {
      hasAlpha = true
      break
    }
  const border = borderStats(img)
  const mask = foregroundMask(img, hasAlpha, border.mean)
  const small = maskBox(mask, img.width, img.height)
  const sharpness = laplacianVariance(img)
  const pieces = small ? countPieces(mask, img.width, img.height, 0.02) : 0
  const issues: PrepIssue[] = []
  if (Math.min(full.width, full.height) < MIN_SIDE) issues.push('lowResolution')
  if (sharpness < BLUR_THRESHOLD) issues.push('blurry')
  if (!small) issues.push('noObject')
  else {
    const edge = 1
    if (small.x <= edge || small.y <= edge || small.x + small.w >= img.width - edge || small.y + small.h >= img.height - edge) issues.push('touchesEdge')
    if (Math.max(small.w / img.width, small.h / img.height) < 0.25) issues.push('tooSmall')
    if (pieces > 1) issues.push('severalObjects')
  }
  if (!hasAlpha && border.spread > 30) issues.push('busyBackground')
  const box = small ? { x: Math.floor(small.x * scale), y: Math.floor(small.y * scale), w: Math.ceil(small.w * scale), h: Math.ceil(small.h * scale) } : null
  return { width: full.width, height: full.height, hasAlpha, box, sharpness, pieces, background: [Math.round(border.mean[0]), Math.round(border.mean[1]), Math.round(border.mean[2])], issues }
}

/**
 * Where to draw the object in a square frame: centred, with `margin` (fraction of the side) around
 * its larger dimension. Returns the source box and the destination square side.
 */
export function framePlan(report: Pick<PrepReport, 'width' | 'height' | 'box'>, margin = 0.1, maxSide = 1536): { source: Box; side: number; dest: Box } {
  const box = report.box ?? { x: 0, y: 0, w: report.width, h: report.height }
  const content = Math.max(box.w, box.h)
  const side = Math.min(maxSide, Math.max(512, Math.round(content / (1 - 2 * margin))))
  const s = (side * (1 - 2 * margin)) / content
  const dw = box.w * s
  const dh = box.h * s
  return { source: box, side, dest: { x: (side - dw) / 2, y: (side - dh) / 2, w: dw, h: dh } }
}
