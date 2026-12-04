/**
 * Sprite sheets (B15.2), pure TS: packs RGBA frames into one atlas image on a grid (the layout
 * every engine can slice) and describes each frame in the TexturePacker "JSON hash" format read
 * by Phaser, PixiJS, Godot importers and others. Frames can be trimmed to their visible pixels;
 * the metadata then keeps the original size and offset so animations do not jump.
 */

export interface SpriteFrame {
  name: string
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface SheetOptions {
  /** Columns of the grid (0 = about square). */
  columns?: number
  /** Transparent pixels between cells and around the sheet. */
  padding?: number
  /** Crop each frame to its non-transparent pixels. */
  trim?: boolean
  /** Round the sheet up to powers of two (older GPUs, some engines). */
  powerOfTwo?: boolean
}

export interface PackedFrame {
  name: string
  /** Where the (trimmed) frame is in the sheet. */
  x: number
  y: number
  w: number
  h: number
  /** Offset of the trimmed pixels inside the original frame. */
  offsetX: number
  offsetY: number
  sourceW: number
  sourceH: number
  trimmed: boolean
}

export interface SpriteSheet {
  width: number
  height: number
  data: Uint8ClampedArray
  /** Grid cell size (the largest frame), useful to slice by grid in Unity or Godot. */
  cellW: number
  cellH: number
  columns: number
  rows: number
  frames: PackedFrame[]
}

/** Bounds of the pixels with alpha > 0, or null when the frame is empty. */
export function opaqueBounds(data: Uint8ClampedArray, w: number, h: number): { x: number; y: number; w: number; h: number } | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) {
    const row = y * w * 4
    for (let x = 0; x < w; x++) {
      if (data[row + x * 4 + 3] === 0) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

const pow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)))

export function packSpriteSheet(frames: readonly SpriteFrame[], opts: SheetOptions = {}): SpriteSheet {
  const pad = Math.max(0, Math.floor(opts.padding ?? 2))
  const n = frames.length
  const columns = Math.max(1, Math.min(n || 1, Math.floor(opts.columns || Math.ceil(Math.sqrt(n || 1)))))
  const rows = Math.max(1, Math.ceil(n / columns))
  // Trimmed source rectangle of each frame (an empty frame keeps a 1×1 transparent pixel).
  const src = frames.map((f) => {
    const b = opts.trim ? opaqueBounds(f.data, f.width, f.height) : null
    if (opts.trim && !b) return { x: 0, y: 0, w: 1, h: 1, trimmed: true }
    return b ? { ...b, trimmed: b.w !== f.width || b.h !== f.height } : { x: 0, y: 0, w: f.width, h: f.height, trimmed: false }
  })
  const cellW = Math.max(1, ...src.map((s) => s.w))
  const cellH = Math.max(1, ...src.map((s) => s.h))
  let width = pad + columns * (cellW + pad)
  let height = pad + rows * (cellH + pad)
  if (opts.powerOfTwo) {
    width = pow2(width)
    height = pow2(height)
  }
  const data = new Uint8ClampedArray(width * height * 4)
  const packed: PackedFrame[] = frames.map((f, i) => {
    const s = src[i]!
    const col = i % columns, row = Math.floor(i / columns)
    const x = pad + col * (cellW + pad)
    const y = pad + row * (cellH + pad)
    const empty = opts.trim && s.w === 1 && s.h === 1 && !opaqueBounds(f.data, f.width, f.height)
    if (!empty) {
      for (let r = 0; r < s.h; r++) {
        const from = ((s.y + r) * f.width + s.x) * 4
        data.set(f.data.subarray(from, from + s.w * 4), ((y + r) * width + x) * 4)
      }
    }
    return { name: f.name, x, y, w: s.w, h: s.h, offsetX: s.x, offsetY: s.y, sourceW: f.width, sourceH: f.height, trimmed: s.trimmed }
  })
  return { width, height, data, cellW, cellH, columns, rows, frames: packed }
}

/** TexturePacker "JSON hash" description of the sheet (`image` = the PNG's file name). */
export function sheetJson(sheet: SpriteSheet, image: string, fps?: number): string {
  const frames: Record<string, unknown> = {}
  for (const f of sheet.frames) {
    frames[f.name] = {
      frame: { x: f.x, y: f.y, w: f.w, h: f.h },
      rotated: false,
      trimmed: f.trimmed,
      spriteSourceSize: { x: f.offsetX, y: f.offsetY, w: f.w, h: f.h },
      sourceSize: { w: f.sourceW, h: f.sourceH },
    }
  }
  return JSON.stringify(
    {
      frames,
      animations: { all: sheet.frames.map((f) => f.name) },
      meta: { app: 'ForMax', version: '1.0', image, format: 'RGBA8888', size: { w: sheet.width, h: sheet.height }, scale: '1', grid: { cellWidth: sheet.cellW, cellHeight: sheet.cellH, columns: sheet.columns, rows: sheet.rows }, ...(fps ? { frameRate: fps } : {}) },
    },
    null,
    2,
  )
}

/** Unique, file-friendly frame names ("Walk 01", "Walk 02"…). */
export function frameNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>()
  return names.map((raw) => {
    const base = raw.trim() || 'frame'
    const k = (seen.get(base) ?? 0) + 1
    seen.set(base, k)
    return k === 1 ? base : `${base} ${k}`
  })
}
