/**
 * 2D canvas with layers (B15.1), pure TS. Each layer is RGBA with alpha; the brush stamps
 * round dabs along the stroke with per-stroke opacity (overlapping dabs never exceed it), the
 * eraser removes coverage, fill is a flood fill on the visible image, shapes rasterize with
 * anti-aliasing. Undo records 64×64 tiles (before/after) of the layer a stroke touched.
 */
export type Blend2D = 'normal' | 'multiply' | 'add'

export interface Layer2D {
  id: string
  name: string
  opacity: number
  visible: boolean
  blend: Blend2D
  data: Uint8ClampedArray
}

export interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface Dab2D {
  x: number
  y: number
  /** Radius in pixels. */
  radius: number
  /** 0–255 RGB. */
  color: [number, number, number]
  /** 0–1 (already multiplied by pressure). */
  opacity: number
  /** 0–1. */
  hardness: number
  erase?: boolean
}

const TILE = 64
const smoothstep = (t: number) => t * t * (3 - 2 * t)
const unionRect = (a: Rect | null, b: Rect | null): Rect | null =>
  !a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }

interface Record2D {
  layerId: string
  tiles: Map<number, { before: Uint8ClampedArray; after: Uint8ClampedArray }>
  bytes: number
}

export class CanvasSession {
  readonly width: number
  readonly height: number
  layers: Layer2D[]
  activeId: string
  /** Composited image (opaque only when a layer below covers it). */
  readonly display: Uint8ClampedArray
  private readonly strokeAlpha: Uint8Array
  private stroke: { layer: Layer2D; tiles: Map<number, Uint8ClampedArray> } | null = null
  private undoStack: Record2D[] = []
  private redoStack: Record2D[] = []
  private undoBytes = 0
  private readonly undoBudget: number
  changed = false

  constructor(width: number, height: number, layers: Layer2D[], undoBudget = 256 * 1024 * 1024) {
    if (!layers.length) throw new Error('canvas: at least one layer')
    this.width = width
    this.height = height
    this.layers = layers
    this.activeId = layers[layers.length - 1]!.id
    this.display = new Uint8ClampedArray(width * height * 4)
    this.strokeAlpha = new Uint8Array(width * height)
    this.undoBudget = undoBudget
    this.composite({ x0: 0, y0: 0, x1: width, y1: height })
  }

  get active(): Layer2D {
    return this.layers.find((l) => l.id === this.activeId) ?? this.layers[this.layers.length - 1]!
  }

  // ── Compositing ─────────────────────────────────────────────────────────
  composite(r: Rect | null): Rect | null {
    if (!r) return null
    const w = this.width
    const out = this.display
    for (let y = r.y0; y < r.y1; y++) {
      for (let x = r.x0; x < r.x1; x++) {
        const i = (y * w + x) * 4
        let cr = 0, cg = 0, cb = 0, ca = 0
        for (const l of this.layers) {
          if (!l.visible || l.opacity <= 0) continue
          const d = l.data
          const a = (d[i + 3]! / 255) * l.opacity
          if (a <= 0) continue
          let sr = d[i]!, sg = d[i + 1]!, sb = d[i + 2]!
          if (ca > 0 && l.blend === 'multiply') {
            sr = (cr * sr) / 255
            sg = (cg * sg) / 255
            sb = (cb * sb) / 255
          } else if (ca > 0 && l.blend === 'add') {
            sr = Math.min(255, cr + sr)
            sg = Math.min(255, cg + sg)
            sb = Math.min(255, cb + sb)
          }
          // "Over" with straight alpha.
          const na = a + ca * (1 - a)
          cr = (sr * a + cr * ca * (1 - a)) / na
          cg = (sg * a + cg * ca * (1 - a)) / na
          cb = (sb * a + cb * ca * (1 - a)) / na
          ca = na
        }
        out[i] = cr
        out[i + 1] = cg
        out[i + 2] = cb
        out[i + 3] = ca * 255
      }
    }
    return r
  }

  // ── Undo plumbing ───────────────────────────────────────────────────────
  private tilesX(): number {
    return Math.ceil(this.width / TILE)
  }

  private readTile(layer: Layer2D, tile: number): Uint8ClampedArray {
    const tx = tile % this.tilesX(), ty = Math.floor(tile / this.tilesX())
    const out = new Uint8ClampedArray(TILE * TILE * 4)
    for (let y = 0; y < TILE; y++) {
      const py = ty * TILE + y
      if (py >= this.height) break
      const x0 = tx * TILE, x1 = Math.min(this.width, x0 + TILE)
      out.set(layer.data.subarray((py * this.width + x0) * 4, (py * this.width + x1) * 4), y * TILE * 4)
    }
    return out
  }

  private writeTile(layer: Layer2D, tile: number, src: Uint8ClampedArray): void {
    const tx = tile % this.tilesX(), ty = Math.floor(tile / this.tilesX())
    for (let y = 0; y < TILE; y++) {
      const py = ty * TILE + y
      if (py >= this.height) break
      const x0 = tx * TILE, x1 = Math.min(this.width, x0 + TILE)
      layer.data.set(src.subarray(y * TILE * 4, y * TILE * 4 + (x1 - x0) * 4), (py * this.width + x0) * 4)
    }
  }

  private tileRect(tiles: Iterable<number>): Rect | null {
    let r: Rect | null = null
    const n = this.tilesX()
    for (const t of tiles) {
      const x0 = (t % n) * TILE, y0 = Math.floor(t / n) * TILE
      r = unionRect(r, { x0, y0, x1: Math.min(this.width, x0 + TILE), y1: Math.min(this.height, y0 + TILE) })
    }
    return r
  }

  private touch(x: number, y: number): void {
    const s = this.stroke!
    const tile = Math.floor(y / TILE) * this.tilesX() + Math.floor(x / TILE)
    if (!s.tiles.has(tile)) s.tiles.set(tile, this.readTile(s.layer, tile))
  }

  private before(x: number, y: number, c: number): number {
    const s = this.stroke!
    const tile = Math.floor(y / TILE) * this.tilesX() + Math.floor(x / TILE)
    const snap = s.tiles.get(tile)
    return snap ? snap[((y % TILE) * TILE + (x % TILE)) * 4 + c]! : s.layer.data[(y * this.width + x) * 4 + c]!
  }

  beginStroke(): void {
    if (this.stroke) this.endStroke()
    this.stroke = { layer: this.active, tiles: new Map() }
    this.strokeAlpha.fill(0)
  }

  endStroke(): boolean {
    const s = this.stroke
    this.stroke = null
    if (!s || !s.tiles.size) return false
    const rec: Record2D = { layerId: s.layer.id, tiles: new Map(), bytes: 0 }
    for (const [t, before] of s.tiles) {
      rec.tiles.set(t, { before, after: this.readTile(s.layer, t) })
      rec.bytes += before.byteLength * 2
    }
    this.undoStack.push(rec)
    this.undoBytes += rec.bytes
    this.redoStack = []
    while (this.undoBytes > this.undoBudget && this.undoStack.length > 1) this.undoBytes -= this.undoStack.shift()!.bytes
    this.changed = true
    return true
  }

  /** Writes pixel (x, y) of the stroke layer with coverage k (0–1) from its pre-stroke value. */
  private put(x: number, y: number, k: number, color: readonly number[], erase: boolean): void {
    const d = this.stroke!.layer.data
    const i = (y * this.width + x) * 4
    const a0 = this.before(x, y, 3) / 255
    if (erase) {
      d[i + 3] = a0 * (1 - k) * 255
      return
    }
    const a = k + a0 * (1 - k)
    for (let c = 0; c < 3; c++) d[i + c] = a > 0 ? (color[c]! * k + this.before(x, y, c) * a0 * (1 - k)) / a : 0
    d[i + 3] = a * 255
  }

  /** One round dab. Returns the changed rectangle. */
  dab(p: Dab2D): Rect | null {
    if (!this.stroke) this.beginStroke()
    const r = Math.max(0.5, p.radius)
    const hard = Math.min(0.999, Math.max(0, p.hardness))
    const x0 = Math.max(0, Math.floor(p.x - r)), x1 = Math.min(this.width, Math.ceil(p.x + r) + 1)
    const y0 = Math.max(0, Math.floor(p.y - r)), y1 = Math.min(this.height, Math.ceil(p.y + r) + 1)
    let rect: Rect | null = null
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) / r
        if (d >= 1) continue
        // Anti-aliased edge even for hard brushes (about one pixel wide).
        const edge = Math.min(1, (1 - d) * r)
        const f = (d <= hard ? 1 : 1 - smoothstep((d - hard) / (1 - hard))) * edge
        const alpha = Math.round(Math.min(1, Math.max(0, p.opacity)) * f * 255)
        const i = y * this.width + x
        if (alpha <= this.strokeAlpha[i]!) continue
        this.touch(x, y)
        this.strokeAlpha[i] = alpha
        this.put(x, y, alpha / 255, p.color, !!p.erase)
        rect = unionRect(rect, { x0: x, y0: y, x1: x + 1, y1: y + 1 })
      }
    }
    return this.composite(rect)
  }

  /**
   * Flood fill from (x, y) on the visible image: neighbours within `tolerance` (0–255, max channel
   * difference) of the clicked color get `color` on the active layer. One undo step.
   */
  fill(x: number, y: number, color: [number, number, number], opacity = 1, tolerance = 32): Rect | null {
    x = Math.floor(x)
    y = Math.floor(y)
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null
    const w = this.width, h = this.height
    const img = this.display
    const s = (y * w + x) * 4
    const ref = [img[s]!, img[s + 1]!, img[s + 2]!, img[s + 3]!]
    const match = (i: number) =>
      Math.max(Math.abs(img[i * 4]! - ref[0]!), Math.abs(img[i * 4 + 1]! - ref[1]!), Math.abs(img[i * 4 + 2]! - ref[2]!), Math.abs(img[i * 4 + 3]! - ref[3]!)) <= tolerance
    const seen = new Uint8Array(w * h)
    const stack = [y * w + x]
    seen[y * w + x] = 1
    this.beginStroke()
    let rect: Rect | null = null
    const k = Math.min(1, Math.max(0, opacity))
    while (stack.length) {
      const i = stack.pop()!
      const px = i % w, py = (i / w) | 0
      this.touch(px, py)
      this.put(px, py, k, color, false)
      rect = unionRect(rect, { x0: px, y0: py, x1: px + 1, y1: py + 1 })
      const n = [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, py > 0 ? i - w : -1, py < h - 1 ? i + w : -1]
      for (const j of n) {
        if (j < 0 || seen[j]) continue
        seen[j] = 1
        if (match(j)) stack.push(j)
      }
    }
    this.endStroke()
    return this.composite(rect)
  }

  /**
   * Rectangle, ellipse or line in one stroke, anti-aliased. `width` is the outline width;
   * filled shapes ignore it. Coordinates in pixels.
   */
  shape(kind: 'rect' | 'ellipse' | 'line', a: [number, number], b: [number, number], color: [number, number, number], opts: { opacity: number; width: number; filled: boolean }): Rect | null {
    this.beginStroke()
    const half = Math.max(0.5, opts.width / 2)
    const pad = opts.filled ? 1 : half + 1
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0]) - pad)), maxX = Math.min(this.width, Math.ceil(Math.max(a[0], b[0]) + pad))
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1]) - pad)), maxY = Math.min(this.height, Math.ceil(Math.max(a[1], b[1]) + pad))
    const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2
    const rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2
    let rect: Rect | null = null
    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        const px = x + 0.5, py = y + 0.5
        // Signed distance (pixels) to the shape boundary: negative inside.
        let sd: number
        if (kind === 'line') {
          const dx = b[0] - a[0], dy = b[1] - a[1]
          const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1)))
          sd = Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy)) - half
        } else if (kind === 'rect') {
          const qx = Math.abs(px - cx) - rx, qy = Math.abs(py - cy) - ry
          sd = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0)
        } else {
          // Ellipse: approximate distance via the normalized radius.
          const nx = (px - cx) / (rx || 1e-6), ny = (py - cy) / (ry || 1e-6)
          const len = Math.hypot(nx, ny)
          sd = (len - 1) * Math.min(rx, ry)
        }
        const cover = kind === 'line' || opts.filled ? Math.min(1, Math.max(0, 0.5 - sd)) : Math.min(1, Math.max(0, half + 0.5 - Math.abs(sd)))
        if (cover <= 0) continue
        this.touch(x, y)
        this.put(x, y, cover * Math.min(1, Math.max(0, opts.opacity)), color, false)
        rect = unionRect(rect, { x0: x, y0: y, x1: x + 1, y1: y + 1 })
      }
    }
    this.endStroke()
    return this.composite(rect)
  }

  /** Pastes RGBA pixels (text, imported image) at (x, y) on the active layer, as one undo step. */
  stamp(rgba: Uint8ClampedArray, w: number, h: number, x: number, y: number): Rect | null {
    this.beginStroke()
    let rect: Rect | null = null
    for (let j = 0; j < h; j++) {
      const py = Math.floor(y) + j
      if (py < 0 || py >= this.height) continue
      for (let i = 0; i < w; i++) {
        const px = Math.floor(x) + i
        if (px < 0 || px >= this.width) continue
        const k = rgba[(j * w + i) * 4 + 3]! / 255
        if (k <= 0) continue
        this.touch(px, py)
        this.put(px, py, k, [rgba[(j * w + i) * 4]!, rgba[(j * w + i) * 4 + 1]!, rgba[(j * w + i) * 4 + 2]!], false)
        rect = unionRect(rect, { x0: px, y0: py, x1: px + 1, y1: py + 1 })
      }
    }
    this.endStroke()
    return this.composite(rect)
  }

  /** Selection rectangle clipped to the canvas (null when nothing is left). */
  private clip(r: { x: number; y: number; w: number; h: number }): { x0: number; y0: number; x1: number; y1: number } | null {
    const x0 = Math.max(0, Math.floor(r.x)), y0 = Math.max(0, Math.floor(r.y))
    const x1 = Math.min(this.width, Math.floor(r.x + r.w)), y1 = Math.min(this.height, Math.floor(r.y + r.h))
    return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null
  }

  /** Makes the selected pixels of the active layer transparent (Select › Delete). One undo step. */
  clearRegion(r: { x: number; y: number; w: number; h: number }): Rect | null {
    const c = this.clip(r)
    if (!c) return null
    this.beginStroke()
    const d = this.stroke!.layer.data
    let any = false
    for (let y = c.y0; y < c.y1; y++)
      for (let x = c.x0; x < c.x1; x++) {
        const i = (y * this.width + x) * 4
        if (d[i + 3] === 0) continue
        this.touch(x, y)
        d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0
        any = true
      }
    this.endStroke()
    return any ? this.composite(c) : null
  }

  /**
   * Moves the selected pixels of the active layer by (dx, dy) (Select tool drag): the source area
   * becomes transparent and the pixels are laid over what is at the destination; whatever falls
   * outside the canvas is lost. One undo step.
   */
  moveRegion(r: { x: number; y: number; w: number; h: number }, dx: number, dy: number): Rect | null {
    const c = this.clip(r)
    dx = Math.round(dx)
    dy = Math.round(dy)
    if (!c || (dx === 0 && dy === 0)) return null
    this.beginStroke()
    const d = this.stroke!.layer.data
    const w = c.x1 - c.x0, h = c.y1 - c.y0
    const copy = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) copy.set(d.subarray(((c.y0 + y) * this.width + c.x0) * 4, ((c.y0 + y) * this.width + c.x1) * 4), y * w * 4)
    for (let y = c.y0; y < c.y1; y++)
      for (let x = c.x0; x < c.x1; x++) {
        this.touch(x, y)
        const i = (y * this.width + x) * 4
        d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0
      }
    let rect: Rect | null = c
    for (let y = 0; y < h; y++) {
      const ty = c.y0 + y + dy
      if (ty < 0 || ty >= this.height) continue
      for (let x = 0; x < w; x++) {
        const tx = c.x0 + x + dx
        if (tx < 0 || tx >= this.width) continue
        const s = (y * w + x) * 4
        const sa = copy[s + 3]! / 255
        if (sa <= 0) continue
        this.touch(tx, ty)
        const i = (ty * this.width + tx) * 4
        const da = d[i + 3]! / 255
        const a = sa + da * (1 - sa)
        for (let k = 0; k < 3; k++) d[i + k] = a > 0 ? (copy[s + k]! * sa + d[i + k]! * da * (1 - sa)) / a : 0
        d[i + 3] = a * 255
        rect = unionRect(rect, { x0: tx, y0: ty, x1: tx + 1, y1: ty + 1 })
      }
    }
    this.endStroke()
    return this.composite(rect)
  }

  /** Color of the visible image at (x, y) (eyedropper). */
  sample(x: number, y: number): [number, number, number] {
    const i = (Math.min(this.height - 1, Math.max(0, Math.floor(y))) * this.width + Math.min(this.width - 1, Math.max(0, Math.floor(x)))) * 4
    return [this.display[i]!, this.display[i + 1]!, this.display[i + 2]!]
  }

  // ── Layers (not undoable on their own; the document command covers the session) ──
  addLayer(id: string, name: string): void {
    const at = this.layers.findIndex((l) => l.id === this.activeId)
    this.layers.splice(at + 1, 0, { id, name, opacity: 1, visible: true, blend: 'normal', data: new Uint8ClampedArray(this.width * this.height * 4) })
    this.activeId = id
    this.changed = true
  }

  removeLayer(id: string): Rect | null {
    if (this.layers.length <= 1) return null
    const i = this.layers.findIndex((l) => l.id === id)
    if (i < 0) return null
    this.layers.splice(i, 1)
    this.undoStack = this.undoStack.filter((r) => r.layerId !== id)
    this.redoStack = this.redoStack.filter((r) => r.layerId !== id)
    if (this.activeId === id) this.activeId = this.layers[Math.max(0, i - 1)]!.id
    this.changed = true
    return this.composite({ x0: 0, y0: 0, x1: this.width, y1: this.height })
  }

  moveLayer(id: string, dir: 1 | -1): Rect | null {
    const i = this.layers.findIndex((l) => l.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= this.layers.length) return null
    ;[this.layers[i], this.layers[j]] = [this.layers[j]!, this.layers[i]!]
    this.changed = true
    return this.composite({ x0: 0, y0: 0, x1: this.width, y1: this.height })
  }

  setLayer(id: string, patch: Partial<Pick<Layer2D, 'name' | 'opacity' | 'visible' | 'blend'>>): Rect | null {
    const l = this.layers.find((x) => x.id === id)
    if (!l) return null
    Object.assign(l, patch)
    this.changed = true
    return this.composite({ x0: 0, y0: 0, x1: this.width, y1: this.height })
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  undo(): Rect | null {
    if (this.stroke) this.endStroke()
    const rec = this.undoStack.pop()
    if (!rec) return null
    const layer = this.layers.find((l) => l.id === rec.layerId)
    if (!layer) return null
    this.undoBytes -= rec.bytes
    for (const [t, { before }] of rec.tiles) this.writeTile(layer, t, before)
    this.redoStack.push(rec)
    this.changed = true
    return this.composite(this.tileRect(rec.tiles.keys()))
  }

  redo(): Rect | null {
    const rec = this.redoStack.pop()
    if (!rec) return null
    const layer = this.layers.find((l) => l.id === rec.layerId)
    if (!layer) return null
    for (const [t, { after }] of rec.tiles) this.writeTile(layer, t, after)
    this.undoStack.push(rec)
    this.undoBytes += rec.bytes
    this.changed = true
    return this.composite(this.tileRect(rec.tiles.keys()))
  }
}

/** The pixels of `rect` from a w-wide RGBA image (Design 2D crop). */
export function cropRgba(data: Uint8ClampedArray, w: number, rect: { x: number; y: number; w: number; h: number }): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rect.w * rect.h * 4)
  for (let r = 0; r < rect.h; r++) {
    const from = ((rect.y + r) * w + rect.x) * 4
    out.set(data.subarray(from, from + rect.w * 4), r * rect.w * 4)
  }
  return out
}
