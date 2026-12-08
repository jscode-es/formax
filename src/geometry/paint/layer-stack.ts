/**
 * Paint layers and masks (B8.2), pure TS. A stack is an opaque base plus layers with alpha;
 * each layer may have a grayscale mask (white shows, black hides). Every layer and mask is a
 * PaintSession on the same mesh (one shared BVH and UV coverage); the stack routes the brush
 * to the active one, keeps one undo order across all of them and composites the result into
 * `display` for the changed rectangle only.
 */
import { growBorders, PaintSession, type DabParams, type DirtyRect, type PaintHit, type PaintMeshInput, type PaintTarget } from './paint-session'

export type BlendMode = 'normal' | 'multiply' | 'add'

export interface PaintLayer {
  id: string
  name: string
  opacity: number
  visible: boolean
  blend: BlendMode
  content: PaintSession
  mask: PaintSession | null
}

export interface LayerInit {
  id: string
  name: string
  opacity?: number
  visible?: boolean
  blend?: BlendMode
  /** RGBA with alpha (default: fully transparent). */
  texels?: Uint8ClampedArray
  /** RGBA, the R channel is the mask (default: no mask). */
  mask?: Uint8ClampedArray
}

/** What a layer looks like to the UI (no texels). */
export interface LayerInfo {
  id: string
  name: string
  opacity: number
  visible: boolean
  blend: BlendMode
  hasMask: boolean
}

export type PaintFocus = { layer: string; target: 'content' | 'mask' }

export const BASE_LAYER = 'base'

const full = (w: number, h: number): DirtyRect => ({ x0: 0, y0: 0, x1: w, y1: h })
const union = (a: DirtyRect | null, b: DirtyRect | null): DirtyRect | null =>
  !a ? b : !b ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }

export class LayerStack implements PaintTarget {
  readonly width: number
  readonly height: number
  readonly display: Uint8ClampedArray
  readonly base: PaintSession
  layers: PaintLayer[] = []
  focus: PaintFocus = { layer: BASE_LAYER, target: 'content' }
  private readonly mesh: PaintMeshInput
  private undoOrder: PaintSession[] = []
  private redoOrder: PaintSession[] = []
  private stroking: PaintSession | null = null
  private coverage: Uint8Array | null = null
  /** Set by any change since creation (strokes, layer edits). */
  changed = false

  constructor(mesh: PaintMeshInput, width: number, height: number, base: Uint8ClampedArray, layers: LayerInit[] = []) {
    this.mesh = mesh
    this.width = width
    this.height = height
    this.display = new Uint8ClampedArray(width * height * 4)
    // The base computes the UV coverage once; layers and masks share it.
    this.base = new PaintSession(mesh, width, height, base)
    for (const l of layers) this.layers.push(this.makeLayer(l))
    if (this.layers.length) this.focus = { layer: this.layers[this.layers.length - 1]!.id, target: 'content' }
    this.composite(full(width, height))
  }

  private coverageMask(): Uint8Array {
    if (!this.coverage) this.coverage = this.base.coverageMask()
    return this.coverage
  }

  private session(texels: Uint8ClampedArray, mode: 'opaque' | 'over'): PaintSession {
    return new PaintSession(this.mesh, this.width, this.height, texels, { mode, bvh: this.base.sharedBvh, coverage: () => this.coverageMask() })
  }

  private makeLayer(l: LayerInit): PaintLayer {
    return {
      id: l.id,
      name: l.name,
      opacity: l.opacity ?? 1,
      visible: l.visible ?? true,
      blend: l.blend ?? 'normal',
      content: this.session(l.texels ?? new Uint8ClampedArray(this.width * this.height * 4), 'over'),
      mask: l.mask ? this.session(l.mask, 'opaque') : null,
    }
  }

  // ── Layers ──────────────────────────────────────────────────────────────
  info(): LayerInfo[] {
    return this.layers.map((l) => ({ id: l.id, name: l.name, opacity: l.opacity, visible: l.visible, blend: l.blend, hasMask: !!l.mask }))
  }

  private layer(id: string): PaintLayer | undefined {
    return this.layers.find((l) => l.id === id)
  }

  /** Adds an empty layer above the focused one and focuses it. */
  addLayer(id: string, name: string): void {
    const at = this.layers.findIndex((l) => l.id === this.focus.layer)
    this.layers.splice(at + 1, 0, this.makeLayer({ id, name }))
    this.focus = { layer: id, target: 'content' }
    this.changed = true
  }

  removeLayer(id: string): DirtyRect | null {
    const i = this.layers.findIndex((l) => l.id === id)
    if (i < 0) return null
    const [gone] = this.layers.splice(i, 1)
    // Strokes on a removed layer can no longer be undone.
    this.undoOrder = this.undoOrder.filter((s) => s !== gone!.content && s !== gone!.mask)
    this.redoOrder = this.redoOrder.filter((s) => s !== gone!.content && s !== gone!.mask)
    if (this.focus.layer === id) this.focus = { layer: this.layers[Math.max(0, i - 1)]?.id ?? BASE_LAYER, target: 'content' }
    this.changed = true
    return this.composite(full(this.width, this.height))
  }

  /** Moves a layer up (+1) or down (−1) in the stack. */
  moveLayer(id: string, dir: 1 | -1): DirtyRect | null {
    const i = this.layers.findIndex((l) => l.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= this.layers.length) return null
    ;[this.layers[i], this.layers[j]] = [this.layers[j]!, this.layers[i]!]
    this.changed = true
    return this.composite(full(this.width, this.height))
  }

  setLayer(id: string, patch: Partial<Pick<PaintLayer, 'name' | 'opacity' | 'visible' | 'blend'>>): DirtyRect | null {
    const l = this.layer(id)
    if (!l) return null
    Object.assign(l, patch)
    this.changed = true
    return patch.name !== undefined && Object.keys(patch).length === 1 ? null : this.composite(full(this.width, this.height))
  }

  /** Adds a white (fully showing) mask to a layer and focuses it. */
  addMask(id: string): void {
    const l = this.layer(id)
    if (!l || l.mask) return
    l.mask = this.session(new Uint8ClampedArray(this.width * this.height * 4).fill(255), 'opaque')
    this.focus = { layer: id, target: 'mask' }
    this.changed = true
  }

  removeMask(id: string): DirtyRect | null {
    const l = this.layer(id)
    if (!l?.mask) return null
    const m = l.mask
    l.mask = null
    this.undoOrder = this.undoOrder.filter((s) => s !== m)
    this.redoOrder = this.redoOrder.filter((s) => s !== m)
    if (this.focus.layer === id) this.focus = { layer: id, target: 'content' }
    this.changed = true
    return this.composite(full(this.width, this.height))
  }

  setFocus(focus: PaintFocus): void {
    const l = this.layer(focus.layer)
    if (focus.layer !== BASE_LAYER && !l) return
    this.focus = focus.target === 'mask' && !l?.mask ? { layer: focus.layer, target: 'content' } : focus
  }

  private focused(): PaintSession {
    if (this.focus.layer === BASE_LAYER) return this.base
    const l = this.layer(this.focus.layer)
    if (!l) return this.base
    return this.focus.target === 'mask' && l.mask ? l.mask : l.content
  }

  // ── Compositing ─────────────────────────────────────────────────────────
  /** Recomputes `display` inside `r` (base, then every visible layer through its mask). */
  composite(r: DirtyRect | null): DirtyRect | null {
    if (!r) return null
    const out = this.display
    const base = this.base.data
    const w = this.width
    for (let y = r.y0; y < r.y1; y++) {
      for (let x = r.x0; x < r.x1; x++) {
        const i = (y * w + x) * 4
        let cr = base[i]!, cg = base[i + 1]!, cb = base[i + 2]!
        for (const l of this.layers) {
          if (!l.visible || l.opacity <= 0) continue
          const src = l.content.data
          let a = (src[i + 3]! / 255) * l.opacity
          if (l.mask) a *= l.mask.data[i]! / 255
          if (a <= 0) continue
          let lr = src[i]!, lg = src[i + 1]!, lb = src[i + 2]!
          if (l.blend === 'multiply') {
            lr = (cr * lr) / 255
            lg = (cg * lg) / 255
            lb = (cb * lb) / 255
          } else if (l.blend === 'add') {
            lr = Math.min(255, cr + lr)
            lg = Math.min(255, cg + lg)
            lb = Math.min(255, cb + lb)
          }
          cr += (lr - cr) * a
          cg += (lg - cg) * a
          cb += (lb - cb) * a
        }
        out[i] = cr
        out[i + 1] = cg
        out[i + 2] = cb
        out[i + 3] = 255
      }
    }
    return r
  }

  // ── PaintTarget ─────────────────────────────────────────────────────────
  raycast(origin: [number, number, number], dir: [number, number, number]): PaintHit | null {
    return this.base.raycast(origin, dir)
  }

  /** Eyedropper: the color as shown (composited). */
  sampleUv(u: number, v: number): [number, number, number] {
    const x = ((Math.floor(u * this.width) % this.width) + this.width) % this.width
    const y = ((Math.floor(v * this.height) % this.height) + this.height) % this.height
    const i = (y * this.width + x) * 4
    return [this.display[i]!, this.display[i + 1]!, this.display[i + 2]!]
  }

  beginStroke(): void {
    if (this.stroking) this.endStroke()
    this.stroking = this.focused()
    this.stroking.beginStroke()
  }

  dab(p: DabParams): DirtyRect | null {
    if (!this.stroking) this.beginStroke()
    const r = this.stroking!.dab(p)
    if (r) this.changed = true
    return this.composite(r)
  }

  endStroke(): void {
    const s = this.stroking
    this.stroking = null
    if (!s) return
    if (s.endStroke()) {
      this.undoOrder.push(s)
      this.redoOrder = []
      for (const other of this.sessions()) if (other !== s) other.clearRedo()
    }
  }

  fill(color: [number, number, number], opacity = 1, pattern?: import('./paint-fill').PaintFill): DirtyRect | null {
    if (this.stroking) this.endStroke()
    const s = this.focused()
    const r = s.fill(color, opacity, pattern)
    if (r) {
      this.undoOrder.push(s)
      this.redoOrder = []
      this.changed = true
    }
    return this.composite(r)
  }

  private sessions(): PaintSession[] {
    return [this.base, ...this.layers.flatMap((l) => (l.mask ? [l.content, l.mask] : [l.content]))]
  }

  get canUndo(): boolean {
    return this.undoOrder.length > 0
  }

  get canRedo(): boolean {
    return this.redoOrder.length > 0
  }

  undo(): DirtyRect | null {
    if (this.stroking) this.endStroke()
    const s = this.undoOrder.pop()
    if (!s) return null
    this.redoOrder.push(s)
    this.changed = true
    return this.composite(s.undo())
  }

  redo(): DirtyRect | null {
    const s = this.redoOrder.pop()
    if (!s) return null
    this.undoOrder.push(s)
    this.changed = true
    return this.composite(s.redo())
  }

  // ── Export ──────────────────────────────────────────────────────────────
  /** Everything the document keeps, with island borders padded. */
  export(padding = 4): { flat: Uint8ClampedArray; base: Uint8ClampedArray; layers: { info: LayerInfo; texels: Uint8ClampedArray; mask: Uint8ClampedArray | null }[] } {
    const flat = this.display.slice()
    const mask = this.coverageMask()
    if (padding > 0) growBorders(flat, mask, this.width, this.height, padding)
    return {
      flat,
      base: this.base.exportRgba(padding),
      layers: this.layers.map((l, k) => ({ info: this.info()[k]!, texels: l.content.exportRgba(padding), mask: l.mask ? l.mask.exportRgba(padding) : null })),
    }
  }
}
