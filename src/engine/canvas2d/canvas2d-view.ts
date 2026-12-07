import type { CanvasSession, Rect } from '@/geometry/raster/canvas-session'
import { canvasPalette, THEME_EVENT } from '../theme/palette'

export type Tool2D = 'select' | 'brush' | 'eraser' | 'fill' | 'shape' | 'text' | 'crop' | 'picker'

/** Brush/tool settings, resolved per event (Ctrl = eraser while painting). */
export interface Tool2DState {
  tool: Tool2D
  /** Brush diameter in image pixels. */
  size: number
  color: [number, number, number]
  opacity: number
  hardness: number
  shape: 'rect' | 'ellipse' | 'line'
  filled: boolean
  tolerance: number
}

export interface Canvas2DBinding {
  canvasId: string
  session: CanvasSession
  tool: (mods: { ctrl: boolean; shift: boolean }) => Tool2DState
  onStroke: () => void
  onPick: (color: [number, number, number]) => void
  /** Text tool click (image pixels). */
  onText: (x: number, y: number) => void
  /** Crop tool: the dragged rectangle in canvas pixels (already clamped, at least 1×1). */
  onCrop: (rect: { x: number; y: number; w: number; h: number }) => void
  /** A tool that does not exist yet was used. */
  onPending: (tool: Tool2D) => void
}

/**
 * Imperative 2D canvas view (B15.1): pan (middle button or space), rectangle selection whose pixels
 * can be moved or deleted (select tool), zoom to the
 * cursor (wheel), fit (double-click), checkerboard behind transparency, brush cursor and shape
 * preview. The composited image lives in an offscreen canvas updated by dirty rectangles.
 */
export class Canvas2DView {
  private readonly canvas = document.createElement('canvas')
  private readonly ctx: CanvasRenderingContext2D
  private image: HTMLCanvasElement | null = null
  private binding: Canvas2DBinding | null = null
  private view = { ox: 0, oy: 0, scale: 1 }
  private raf = 0
  private pointer: { x: number; y: number } | null = null
  private drag: { kind: 'pan' | 'paint' | 'shape' | 'crop' | 'select' | 'moveSel'; sx: number; sy: number; ox: number; oy: number; last?: [number, number]; state?: Tool2DState } | null = null
  /** Select tool: the selected rectangle in canvas pixels (null = nothing selected). */
  private selection: { x: number; y: number; w: number; h: number } | null = null
  private space = false
  private readonly observer: ResizeObserver
  private palette = canvasPalette()

  constructor(private readonly container: HTMLElement) {
    this.ctx = this.canvas.getContext('2d')!
    this.canvas.className = 'canvas2d-surface'
    container.appendChild(this.canvas)
    const c = this.canvas
    c.addEventListener('pointerdown', this.onDown)
    c.addEventListener('pointermove', this.onMove)
    c.addEventListener('pointerup', this.onUp)
    c.addEventListener('pointerleave', this.onLeave)
    c.addEventListener('wheel', this.onWheel, { passive: false })
    c.addEventListener('dblclick', this.onDouble)
    c.addEventListener('contextmenu', (e) => e.preventDefault())
    window.addEventListener('keydown', this.onKey)
    window.addEventListener('keyup', this.onKey)
    // Capture: Delete and Escape act on the 2D selection before the app's shortcuts see them.
    window.addEventListener('keydown', this.onSelectionKey, { capture: true })
    window.addEventListener(THEME_EVENT, this.onTheme)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(container)
    this.resize()
  }

  set(binding: Canvas2DBinding | null): void {
    const sameCanvas = binding && this.binding && binding.canvasId === this.binding.canvasId && binding.session.width === this.binding.session.width && binding.session.height === this.binding.session.height
    this.binding = binding
    this.drag = null
    if (!sameCanvas) this.selection = null
    if (!binding) {
      this.image = null
      this.request()
      return
    }
    const img = document.createElement('canvas')
    img.width = binding.session.width
    img.height = binding.session.height
    this.image = img
    this.refresh(null)
    if (!sameCanvas) this.fit()
  }

  /** Copies the composited pixels of `r` (null = all) to the offscreen image. */
  refresh(r: Rect | null): void {
    const b = this.binding
    if (!b || !this.image) return
    const { width: w, height: h } = b.session
    const rect = r ?? { x0: 0, y0: 0, x1: w, y1: h }
    const rw = rect.x1 - rect.x0, rh = rect.y1 - rect.y0
    if (rw <= 0 || rh <= 0) return
    const data = new Uint8ClampedArray(rw * rh * 4)
    for (let y = 0; y < rh; y++) data.set(b.session.display.subarray(((rect.y0 + y) * w + rect.x0) * 4, ((rect.y0 + y) * w + rect.x1) * 4), y * rw * 4)
    this.image.getContext('2d')!.putImageData(new ImageData(data, rw, rh), rect.x0, rect.y0)
    this.request()
  }

  fit(): void {
    const b = this.binding
    const cw = this.container.clientWidth, ch = this.container.clientHeight
    if (!b || !cw || !ch) return
    const scale = Math.min((cw - 48) / b.session.width, (ch - 48) / b.session.height)
    this.view = { scale: Math.max(0.02, scale), ox: (cw - b.session.width * scale) / 2, oy: (ch - b.session.height * scale) / 2 }
    this.request()
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1
    const w = this.container.clientWidth, h = this.container.clientHeight
    if (!w || !h) return
    this.canvas.width = w * dpr
    this.canvas.height = h * dpr
    this.canvas.style.width = `${w}px`
    this.canvas.style.height = `${h}px`
    if (this.binding && this.view.scale === 1 && this.view.ox === 0) this.fit()
    this.request()
  }

  private request(): void {
    if (this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = 0
      this.draw()
    })
  }

  private toImage(e: { clientX: number; clientY: number }): [number, number] {
    const r = this.canvas.getBoundingClientRect()
    return [(e.clientX - r.left - this.view.ox) / this.view.scale, (e.clientY - r.top - this.view.oy) / this.view.scale]
  }

  private draw(): void {
    const dpr = window.devicePixelRatio || 1
    const ctx = this.ctx
    const p = this.palette
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = p.viewportBg
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
    const b = this.binding
    if (!b || !this.image) return
    const { ox, oy, scale } = this.view
    const w = b.session.width * scale, h = b.session.height * scale
    // Checkerboard behind transparent pixels (screen-space squares).
    const sq = 8
    ctx.save()
    ctx.beginPath()
    ctx.rect(ox, oy, w, h)
    ctx.clip()
    ctx.fillStyle = p.light ? '#ffffff' : '#3a3c44'
    ctx.fillRect(ox, oy, w, h)
    ctx.fillStyle = p.light ? '#dcdde3' : '#2c2e35'
    for (let y = Math.floor(oy / sq) * sq; y < oy + h; y += sq) {
      for (let x = Math.floor(ox / sq) * sq + ((y / sq) % 2 === 0 ? 0 : sq); x < ox + w; x += sq * 2) ctx.fillRect(x, y, sq, sq)
    }
    ctx.restore()
    ctx.imageSmoothingEnabled = scale < 2 // crisp pixels when zoomed in
    ctx.drawImage(this.image, ox, oy, w, h)
    ctx.strokeStyle = p.border
    ctx.lineWidth = 1
    ctx.strokeRect(ox - 0.5, oy - 0.5, w + 1, h + 1)

    // Shape preview while dragging.
    const d = this.drag
    if (d?.kind === 'shape' && d.state && this.pointer) {
      const [ax, ay] = [d.sx, d.sy]
      const [bx, by] = this.toImage({ clientX: this.pointer.x, clientY: this.pointer.y })
      ctx.strokeStyle = p.accent
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      const X = (v: number) => ox + v * scale, Y = (v: number) => oy + v * scale
      if (d.state.shape === 'line') {
        ctx.moveTo(X(ax), Y(ay))
        ctx.lineTo(X(bx), Y(by))
      } else if (d.state.shape === 'rect') ctx.rect(X(Math.min(ax, bx)), Y(Math.min(ay, by)), Math.abs(bx - ax) * scale, Math.abs(by - ay) * scale)
      else ctx.ellipse(X((ax + bx) / 2), Y((ay + by) / 2), (Math.abs(bx - ax) / 2) * scale, (Math.abs(by - ay) / 2) * scale, 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }

    // Crop preview: the area outside the rectangle is dimmed.
    if (d?.kind === 'crop' && this.pointer) {
      const r = this.cropRect(d.sx, d.sy, this.toImage({ clientX: this.pointer.x, clientY: this.pointer.y }))
      const X = ox + r.x * scale, Y = oy + r.y * scale, W = r.w * scale, H = r.h * scale
      ctx.fillStyle = 'rgba(0,0,0,0.45)'
      ctx.fillRect(ox, oy, w, Y - oy)
      ctx.fillRect(ox, Y + H, w, oy + h - Y - H)
      ctx.fillRect(ox, Y, X - ox, H)
      ctx.fillRect(X + W, Y, ox + w - X - W, H)
      ctx.strokeStyle = p.accent
      ctx.setLineDash([4, 3])
      ctx.strokeRect(X + 0.5, Y + 0.5, W - 1, H - 1)
      ctx.setLineDash([])
    }

    // Selection: marching outline, the new one while dragging, and the pixels while moving them.
    const selRect = d?.kind === 'select' && this.pointer ? this.cropRect(d.sx, d.sy, this.toImage({ clientX: this.pointer.x, clientY: this.pointer.y })) : this.selection
    if (selRect && b.tool({ ctrl: false, shift: false }).tool === 'select') {
      let { x: sx, y: sy } = selRect
      if (d?.kind === 'moveSel' && this.pointer) {
        const [px, py] = this.toImage({ clientX: this.pointer.x, clientY: this.pointer.y })
        sx += Math.round(px - d.sx)
        sy += Math.round(py - d.sy)
        ctx.globalAlpha = 0.85
        ctx.drawImage(this.image, selRect.x, selRect.y, selRect.w, selRect.h, ox + sx * scale, oy + sy * scale, selRect.w * scale, selRect.h * scale)
        ctx.globalAlpha = 1
      }
      const X = ox + sx * scale, Y = oy + sy * scale, W = selRect.w * scale, H = selRect.h * scale
      ctx.strokeStyle = p.light ? '#000000' : '#ffffff'
      ctx.strokeRect(X + 0.5, Y + 0.5, W - 1, H - 1)
      ctx.strokeStyle = p.accent
      ctx.setLineDash([4, 4])
      ctx.strokeRect(X + 0.5, Y + 0.5, W - 1, H - 1)
      ctx.setLineDash([])
    }

    // Brush cursor.
    if (this.pointer && !this.drag?.kind.startsWith('pan')) {
      const st = b.tool({ ctrl: false, shift: false })
      if (st.tool === 'brush' || st.tool === 'eraser') {
        const r = this.canvas.getBoundingClientRect()
        ctx.strokeStyle = p.light ? 'rgba(0,0,0,0.7)' : 'rgba(255,255,255,0.8)'
        ctx.beginPath()
        ctx.arc(this.pointer.x - r.left, this.pointer.y - r.top, Math.max(1, (st.size / 2) * scale), 0, Math.PI * 2)
        ctx.stroke()
      }
    }
  }

  // ── Input ──────────────────────────────────────────────────────────────
  private onKey = (e: KeyboardEvent) => {
    if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) this.space = e.type === 'keydown'
  }

  private onSelectionKey = (e: KeyboardEvent) => {
    const b = this.binding
    if (!b || !this.selection || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
    if (b.tool({ ctrl: false, shift: false }).tool !== 'select' || !this.canvas.isConnected || this.canvas.offsetParent === null) return
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      this.refresh(b.session.clearRegion(this.selection))
      b.onStroke()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      this.selection = null
      this.request()
    }
  }

  private onTheme = () => {
    this.palette = canvasPalette()
    this.request()
  }

  private dabAt(x: number, y: number, e: PointerEvent, st: Tool2DState): void {
    const pressure = e.pointerType === 'pen' ? Math.max(0.05, e.pressure) : 1
    const r = this.binding!.session.dab({ x, y, radius: st.size / 2, color: st.color, opacity: st.opacity * pressure, hardness: st.hardness, erase: st.tool === 'eraser' })
    this.refresh(r)
  }

  private onDown = (e: PointerEvent) => {
    const b = this.binding
    if (!b) return
    this.canvas.setPointerCapture(e.pointerId)
    const st = b.tool({ ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })
    if (e.button === 1 || e.button === 2 || this.space) {
      this.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: this.view.ox, oy: this.view.oy }
      this.canvas.style.cursor = 'grabbing'
      return
    }
    if (e.button !== 0) return
    const [x, y] = this.toImage(e)
    switch (st.tool) {
      case 'brush':
      case 'eraser':
        b.session.beginStroke()
        this.drag = { kind: 'paint', sx: x, sy: y, ox: 0, oy: 0, last: [x, y], state: st }
        this.dabAt(x, y, e, st)
        return
      case 'fill':
        this.refresh(b.session.fill(x, y, st.color, st.opacity, st.tolerance))
        b.onStroke()
        return
      case 'picker':
        b.onPick(b.session.sample(x, y))
        return
      case 'shape':
        this.drag = { kind: 'shape', sx: x, sy: y, ox: 0, oy: 0, state: st }
        return
      case 'text':
        b.onText(x, y)
        return
      case 'crop':
        this.drag = { kind: 'crop', sx: x, sy: y, ox: 0, oy: 0, state: st }
        return
      case 'select': {
        // Inside the selection: move its pixels; elsewhere: draw a new selection.
        const sel = this.selection
        const inside = sel && x >= sel.x && x < sel.x + sel.w && y >= sel.y && y < sel.y + sel.h
        this.drag = { kind: inside ? 'moveSel' : 'select', sx: x, sy: y, ox: 0, oy: 0, state: st }
        return
      }
      default:
        b.onPending(st.tool)
    }
  }

  private onMove = (e: PointerEvent) => {
    this.pointer = { x: e.clientX, y: e.clientY }
    const d = this.drag
    if (d?.kind === 'pan') {
      this.view.ox = d.ox + (e.clientX - d.sx)
      this.view.oy = d.oy + (e.clientY - d.sy)
    } else if (d?.kind === 'paint' && d.state && d.last) {
      const [x, y] = this.toImage(e)
      // Dabs every quarter of the radius along the path.
      const spacing = Math.max(0.5, d.state.size / 8)
      const dist = Math.hypot(x - d.last[0], y - d.last[1])
      const steps = Math.min(200, Math.floor(dist / spacing))
      for (let k = 1; k <= steps; k++) {
        const t = (k * spacing) / dist
        this.dabAt(d.last[0] + (x - d.last[0]) * t, d.last[1] + (y - d.last[1]) * t, e, d.state)
      }
      if (steps > 0) {
        const t = Math.min(1, (steps * spacing) / dist)
        d.last = [d.last[0] + (x - d.last[0]) * t, d.last[1] + (y - d.last[1]) * t]
      }
    }
    this.request()
  }

  /** Whole-pixel rectangle between two image points, inside the canvas. */
  private cropRect(sx: number, sy: number, end: [number, number]): { x: number; y: number; w: number; h: number } {
    const b = this.binding!
    const W = b.session.width, H = b.session.height
    const x0 = Math.max(0, Math.min(W - 1, Math.floor(Math.min(sx, end[0]))))
    const y0 = Math.max(0, Math.min(H - 1, Math.floor(Math.min(sy, end[1]))))
    const x1 = Math.max(x0 + 1, Math.min(W, Math.ceil(Math.max(sx, end[0]))))
    const y1 = Math.max(y0 + 1, Math.min(H, Math.ceil(Math.max(sy, end[1]))))
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  }

  private onUp = (e: PointerEvent) => {
    const d = this.drag
    const b = this.binding
    this.drag = null
    this.canvas.style.cursor = ''
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId)
    if (!b || !d) return
    if (d.kind === 'paint') {
      b.session.endStroke()
      b.onStroke()
    } else if (d.kind === 'shape' && d.state) {
      const end = this.toImage(e)
      if (Math.hypot(end[0] - d.sx, end[1] - d.sy) >= 1) {
        this.refresh(b.session.shape(d.state.shape, [d.sx, d.sy], end, d.state.color, { opacity: d.state.opacity, width: Math.max(1, d.state.size / 4), filled: d.state.filled }))
        b.onStroke()
      }
    } else if (d.kind === 'select') {
      const end = this.toImage(e)
      this.selection = Math.hypot(end[0] - d.sx, end[1] - d.sy) >= 2 ? this.cropRect(d.sx, d.sy, end) : null
    } else if (d.kind === 'moveSel' && this.selection) {
      const end = this.toImage(e)
      const dx = Math.round(end[0] - d.sx), dy = Math.round(end[1] - d.sy)
      if (dx || dy) {
        this.refresh(b.session.moveRegion(this.selection, dx, dy))
        this.selection = { ...this.selection, x: this.selection.x + dx, y: this.selection.y + dy }
        b.onStroke()
      }
} else if (d.kind === 'crop') {
      const end = this.toImage(e)
      // A click (no drag) does nothing; a drag crops to the rectangle.
      if (Math.hypot(end[0] - d.sx, end[1] - d.sy) >= 2) b.onCrop(this.cropRect(d.sx, d.sy, end))
    }
    this.request()
  }

  private onLeave = () => {
    this.pointer = null
    this.request()
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault()
    const r = this.canvas.getBoundingClientRect()
    const px = e.clientX - r.left, py = e.clientY - r.top
    const k = e.deltaY < 0 ? 1.15 : 1 / 1.15
    const scale = Math.min(64, Math.max(0.02, this.view.scale * k))
    const f = scale / this.view.scale
    this.view = { scale, ox: px - (px - this.view.ox) * f, oy: py - (py - this.view.oy) * f }
    this.request()
  }

  private onDouble = () => this.fit()

  dispose(): void {
    cancelAnimationFrame(this.raf)
    this.observer.disconnect()
    window.removeEventListener('keydown', this.onKey)
    window.removeEventListener('keyup', this.onKey)
    window.removeEventListener('keydown', this.onSelectionKey, { capture: true })
    window.removeEventListener(THEME_EVENT, this.onTheme)
    this.canvas.remove()
  }
}
