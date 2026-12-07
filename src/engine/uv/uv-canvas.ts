/**
 * 2D UV editor canvas (B7.2): draws the UV layout over the 0..1 tile, picks islands, pans/zooms
 * and drags the selection. Framework-agnostic like ViewportEngine; React only wires callbacks.
 * The full wireframe is rendered once into an offscreen layer; dragging only redraws the selection.
 */
import { canvasPalette, THEME_EVENT, withAlpha } from '../theme/palette'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import type { IslandInfo } from '@/geometry/uv/island-ops'

export interface UvCanvasCallbacks {
  /** Island clicked (null = empty space). */
  onPick: (island: number | null, additive: boolean) => void
  /** Selection dragged by (du, dv) in UV units. */
  onMove: (du: number, dv: number) => void
}

const PICK_CELLS = 128

export class UvCanvas {
  private readonly canvas = document.createElement('canvas')
  private readonly ctx: CanvasRenderingContext2D
  private readonly layer = document.createElement('canvas')
  private mesh: MeshData | null = null
  private islands: IslandInfo[] = []
  private islandOfTri = new Int32Array(0)
  private allTris = new Uint32Array(0)
  private pickGrid: number[][] = []
  private selected = new Set<number>()
  private hovered: number | null = null
  /** View: UV (0,0) at pixel (ox, oy), `scale` px per UV unit, v up. */
  private view = { ox: 0, oy: 0, scale: 300 }
  /** The view follows the panel (stays framed) until the user pans or zooms; `fit()` restores it. */
  private autoFit = true
  private drag: { mode: 'pan' | 'move'; x: number; y: number; du: number; dv: number; moved: boolean } | null = null
  private readonly observer: ResizeObserver
  private layerDirty = true
  private palette = canvasPalette()
  private raf = 0
  /** The material's colour map, drawn on the 0..1 tile (null = plain tile). */
  private background: CanvasImageSource | null = null

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: UvCanvasCallbacks,
  ) {
    this.ctx = this.canvas.getContext('2d')!
    this.canvas.className = 'uv-canvas'
    container.appendChild(this.canvas)
    this.canvas.addEventListener('pointerdown', this.onDown)
    this.canvas.addEventListener('pointermove', this.onMoveEvent)
    this.canvas.addEventListener('pointerup', this.onUp)
    this.canvas.addEventListener('pointerleave', this.onLeave)
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false })
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(container)
    window.addEventListener(THEME_EVENT, this.onTheme)
    this.resize()
    this.fit()
  }

  /** Light/dark theme or accent changed: repaint with the new palette. */
  private onTheme = () => {
    this.palette = canvasPalette()
    this.layerDirty = true
    this.request()
  }

  setMesh(mesh: MeshData | null, islands: IslandInfo[]): void {
    this.mesh = mesh?.uvs ? mesh : null
    this.islands = this.mesh ? islands : []
    this.islandOfTri = new Int32Array(mesh ? mesh.indices.length / 3 : 0).fill(-1)
    this.allTris = Uint32Array.from({ length: this.islandOfTri.length }, (_, i) => i)
    this.islands.forEach((is, i) => is.tris.forEach((t) => (this.islandOfTri[t] = i)))
    this.buildPickGrid()
    this.layerDirty = true
    this.request()
  }

  /** Texture shown under the layout (glTF convention: its top row is v = 0). */
  setBackground(image: CanvasImageSource | null): void {
    this.background = image
    this.layerDirty = true
    this.request()
  }

  setSelection(ids: readonly number[]): void {
    this.selected = new Set(ids)
    this.request()
  }

  /** Frames the 0..1 tile. */
  fit(): void {
    this.autoFit = true
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    // Hidden or not laid out yet: the first real size frames it (see `resize`).
    if (!w || !h) return
    const scale = Math.min(w, h) * 0.86
    this.view = { scale, ox: (w - scale) / 2, oy: (h + scale) / 2 }
    this.layerDirty = true
    this.request()
  }

  dispose(): void {
    window.removeEventListener(THEME_EVENT, this.onTheme)
    cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    this.canvas.remove()
  }

  // ── Coordinates ──────────────────────────────────────────────────────────
  private toPx(u: number, v: number): [number, number] {
    return [this.view.ox + u * this.view.scale, this.view.oy - v * this.view.scale]
  }

  private toUv(x: number, y: number): [number, number] {
    return [(x - this.view.ox) / this.view.scale, (this.view.oy - y) / this.view.scale]
  }

  private local(e: PointerEvent | WheelEvent): [number, number] {
    const r = this.canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  // ── Picking (uniform grid of triangles in UV space) ─────────────────────
  private buildPickGrid(): void {
    this.pickGrid = Array.from({ length: PICK_CELLS * PICK_CELLS }, () => [])
    const m = this.mesh
    if (!m?.uvs) return
    const uv = m.uvs
    const idx = m.indices
    const cell = (x: number) => Math.min(PICK_CELLS - 1, Math.max(0, Math.floor(x * PICK_CELLS)))
    for (let t = 0; t < idx.length / 3; t++) {
      let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity
      for (let k = 0; k < 3; k++) {
        const v = idx[t * 3 + k]! * 2
        u0 = Math.min(u0, uv[v]!)
        u1 = Math.max(u1, uv[v]!)
        v0 = Math.min(v0, uv[v + 1]!)
        v1 = Math.max(v1, uv[v + 1]!)
      }
      // Islands outside 0..1 are clamped into the border cells (still pickable).
      for (let j = cell(v0); j <= cell(v1); j++) for (let i = cell(u0); i <= cell(u1); i++) this.pickGrid[j * PICK_CELLS + i]!.push(t)
    }
  }

  private pick(u: number, v: number): number | null {
    const m = this.mesh
    if (!m?.uvs) return null
    const i = Math.min(PICK_CELLS - 1, Math.max(0, Math.floor(u * PICK_CELLS)))
    const j = Math.min(PICK_CELLS - 1, Math.max(0, Math.floor(v * PICK_CELLS)))
    const uv = m.uvs
    const idx = m.indices
    for (const t of this.pickGrid[j * PICK_CELLS + i]!) {
      const a = idx[t * 3]! * 2
      const b = idx[t * 3 + 1]! * 2
      const c = idx[t * 3 + 2]! * 2
      const d1 = (u - uv[b]!) * (uv[a + 1]! - uv[b + 1]!) - (uv[a]! - uv[b]!) * (v - uv[b + 1]!)
      const d2 = (u - uv[c]!) * (uv[b + 1]! - uv[c + 1]!) - (uv[b]! - uv[c]!) * (v - uv[c + 1]!)
      const d3 = (u - uv[a]!) * (uv[c + 1]! - uv[a + 1]!) - (uv[c]! - uv[a]!) * (v - uv[a + 1]!)
      const neg = d1 < 0 || d2 < 0 || d3 < 0
      const pos = d1 > 0 || d2 > 0 || d3 > 0
      if (!(neg && pos)) return this.islandOfTri[t]! >= 0 ? this.islandOfTri[t]! : null
    }
    return null
  }

  // ── Input ───────────────────────────────────────────────────────────────
  private onDown = (e: PointerEvent) => {
    const [x, y] = this.local(e)
    this.canvas.setPointerCapture(e.pointerId)
    if (e.button === 1 || e.button === 2 || e.altKey) {
      this.drag = { mode: 'pan', x, y, du: 0, dv: 0, moved: false }
      return
    }
    if (e.button !== 0) return
    const [u, v] = this.toUv(x, y)
    const hit = this.pick(u, v)
    if (hit !== null && this.selected.has(hit) && !e.shiftKey) {
      this.drag = { mode: 'move', x, y, du: 0, dv: 0, moved: false }
      return
    }
    this.callbacks.onPick(hit, e.shiftKey)
    // Click-and-drag on an unselected island selects it and moves it straight away.
    if (hit !== null) this.drag = { mode: 'move', x, y, du: 0, dv: 0, moved: false }
  }

  private onMoveEvent = (e: PointerEvent) => {
    const [x, y] = this.local(e)
    const d = this.drag
    if (!d) {
      const hit = this.pick(...this.toUv(x, y))
      if (hit !== this.hovered) {
        this.hovered = hit
        this.request()
      }
      return
    }
    if (d.mode === 'pan') {
      this.view.ox += x - d.x
      this.view.oy += y - d.y
      this.autoFit = false
      d.x = x
      d.y = y
      this.layerDirty = true
    } else {
      d.du = (x - d.x) / this.view.scale
      d.dv = -(y - d.y) / this.view.scale
      // Ctrl snaps to 1/64 of the tile.
      if (e.ctrlKey) {
        d.du = Math.round(d.du * 64) / 64
        d.dv = Math.round(d.dv * 64) / 64
      }
      d.moved = d.moved || Math.abs(x - d.x) + Math.abs(y - d.y) > 2
    }
    this.request()
  }

  private onUp = (e: PointerEvent) => {
    const d = this.drag
    this.drag = null
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId)
    if (d?.mode === 'move' && d.moved && (d.du || d.dv)) this.callbacks.onMove(d.du, d.dv)
    this.request()
  }

  private onLeave = () => {
    if (this.hovered !== null) {
      this.hovered = null
      this.request()
    }
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const [x, y] = this.local(e)
    const [u, v] = this.toUv(x, y)
    const factor = Math.exp(-e.deltaY * 0.0015)
    this.autoFit = false
    this.view.scale = Math.min(20000, Math.max(40, this.view.scale * factor))
    // Zoom about the cursor.
    this.view.ox = x - u * this.view.scale
    this.view.oy = y + v * this.view.scale
    this.layerDirty = true
    this.request()
  }

  // ── Drawing ─────────────────────────────────────────────────────────────
  private resize(): void {
    const dpr = window.devicePixelRatio || 1
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    if (!w || !h) return
    for (const c of [this.canvas, this.layer]) {
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
    }
    this.canvas.style.width = `${w}px`
    this.canvas.style.height = `${h}px`
    if (this.autoFit) return this.fit()
    this.layerDirty = true
    this.request()
  }

  private request(): void {
    if (!this.raf) this.raf = requestAnimationFrame(() => {
      this.raf = 0
      this.draw()
    })
  }

  private trianglesPath(ctx: CanvasRenderingContext2D, tris: ArrayLike<number>, du = 0, dv = 0): void {
    const m = this.mesh!
    const uv = m.uvs!
    const idx = m.indices
    ctx.beginPath()
    for (let n = 0; n < tris.length; n++) {
      const t = tris[n]!
      for (let k = 0; k <= 3; k++) {
        const v = idx[t * 3 + (k % 3)]! * 2
        const [x, y] = this.toPx(uv[v]! + du, uv[v + 1]! + dv)
        if (k === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
    }
  }

  private drawLayer(): void {
    const dpr = window.devicePixelRatio || 1
    const ctx = this.layer.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, this.layer.width, this.layer.height)
    // 0..1 tile with a 8×8 grid.
    const [x0, y0] = this.toPx(0, 1)
    const s = this.view.scale
    ctx.fillStyle = this.palette.tile
    ctx.fillRect(x0, y0, s, s)
    if (this.background) {
      // v grows upwards here while image rows go down from v = 0: draw it flipped.
      ctx.save()
      ctx.globalAlpha = 0.85
      ctx.translate(x0, y0 + s)
      ctx.scale(1, -1)
      ctx.drawImage(this.background, 0, 0, s, s)
      ctx.restore()
    }
    ctx.strokeStyle = this.palette.tileGrid
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let i = 0; i <= 8; i++) {
      ctx.moveTo(x0 + (s * i) / 8, y0)
      ctx.lineTo(x0 + (s * i) / 8, y0 + s)
      ctx.moveTo(x0, y0 + (s * i) / 8)
      ctx.lineTo(x0 + s, y0 + (s * i) / 8)
    }
    ctx.stroke()
    if (this.mesh) {
      ctx.strokeStyle = this.palette.edge
      ctx.lineWidth = 0.6
      this.trianglesPath(ctx, this.allTris)
      ctx.stroke()
    }
    this.layerDirty = false
  }

  private draw(): void {
    const dpr = window.devicePixelRatio || 1
    if (this.layerDirty) this.drawLayer()
    const ctx = this.ctx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    ctx.drawImage(this.layer, 0, 0)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (!this.mesh) return
    const d = this.drag?.mode === 'move' ? this.drag : null
    if (this.hovered !== null && !this.selected.has(this.hovered)) {
      this.trianglesPath(ctx, this.islands[this.hovered]!.tris)
      ctx.fillStyle = withAlpha(this.palette.accent, 0.12)
      ctx.fill()
    }
    for (const i of this.selected) {
      const is = this.islands[i]
      if (!is) continue
      this.trianglesPath(ctx, is.tris, d?.du ?? 0, d?.dv ?? 0)
      ctx.fillStyle = withAlpha(this.palette.accent, 0.28)
      ctx.fill()
      ctx.strokeStyle = this.palette.accent
      ctx.lineWidth = 0.8
      ctx.stroke()
    }
  }
}
