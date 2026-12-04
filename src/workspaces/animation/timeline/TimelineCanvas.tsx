'use client'

import { useEffect, useRef } from 'react'
import { canvasPalette, THEME_EVENT } from '@/engine/theme/palette'
import { moveSelectionKeys } from '@/lib/animation/animation-mode'
import { useTimelineStore } from '@/stores/timeline-store'
import { TIMELINE_FIT_EVENT } from './timeline-events'

const RULER_H = 26
const LEFT_PAD = 28
const NICE_STEPS = [1, 2, 5, 10, 12, 24, 48, 96, 120, 240, 480, 960]
const MIN_TICK_PX = 56

function timelinePalette() {
  const p = canvasPalette()
  return {
    bg: p.panel,
    outside: p.outside,
    ruler: p.ruler,
    grid: p.light ? '#e3e5ea' : '#1e2025',
    gridMajor: p.tileGrid,
    text: p.text,
    border: p.border,
    accent: p.accent,
    key: p.key,
    keyCurrent: p.keyCurrent,
  }
}

interface View {
  /** Frame shown at x = LEFT_PAD. */
  offset: number
  /** Pixels per frame. */
  ppf: number
}

/** Ruler, grid, frame range, keyframes and draggable playhead. Ctrl+wheel zooms, wheel pans. */
export function TimelineCanvas() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef<View | null>(null)
  const drawRef = useRef<() => void>(() => {})

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!wrap || !canvas || !ctx) return

    const size = { w: 0, h: 0 }
    // Canvas colors follow the light/dark theme and the accent (repainted on change).
    let C = timelinePalette()

    const fitView = () => {
      const { start, end } = useTimelineStore.getState()
      const usable = Math.max(100, size.w - LEFT_PAD - 24)
      viewRef.current = { offset: start, ppf: usable / (end - start + 1) }
    }

    const draw = () => {
      const view = viewRef.current
      if (!view || size.w === 0) return
      const { current, start, end, keyframes } = useTimelineStore.getState()
      const x = (f: number) => LEFT_PAD + (f - view.offset) * view.ppf
      const frameAt = (px: number) => view.offset + (px - LEFT_PAD) / view.ppf

      ctx.clearRect(0, 0, size.w, size.h)

      // Background + outside range shading
      ctx.fillStyle = C.outside
      ctx.fillRect(0, RULER_H, size.w, size.h - RULER_H)
      ctx.fillStyle = C.bg
      const rx0 = Math.max(0, x(start))
      const rx1 = Math.min(size.w, x(end + 1))
      if (rx1 > rx0) ctx.fillRect(rx0, RULER_H, rx1 - rx0, size.h - RULER_H)

      // Ruler
      ctx.fillStyle = C.ruler
      ctx.fillRect(0, 0, size.w, RULER_H)
      ctx.fillStyle = C.border
      ctx.fillRect(0, RULER_H - 1, size.w, 1)

      // Ticks + grid
      const step = NICE_STEPS.find((s) => s * view.ppf >= MIN_TICK_PX) ?? NICE_STEPS[NICE_STEPS.length - 1]!
      const minor = step >= 2 ? step / 2 : step
      const first = Math.floor(frameAt(0) / minor) * minor
      const last = Math.ceil(frameAt(size.w))
      ctx.font = '11px system-ui, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      for (let f = Math.max(0, first); f <= last; f += minor) {
        const px = Math.round(x(f)) + 0.5
        const major = f % step === 0
        ctx.fillStyle = major ? C.gridMajor : C.grid
        ctx.fillRect(px, RULER_H, 1, size.h - RULER_H)
        if (major) {
          ctx.fillStyle = C.text
          ctx.fillText(String(f), px, RULER_H / 2)
        }
      }

      // Keyframes (diamonds)
      const cy = RULER_H + Math.min(28, (size.h - RULER_H) / 2)
      for (const k of keyframes) {
        const px = x(k)
        if (px < -8 || px > size.w + 8) continue
        ctx.fillStyle = k === current ? C.keyCurrent : C.key
        ctx.beginPath()
        ctx.moveTo(px, cy - 6)
        ctx.lineTo(px + 6, cy)
        ctx.lineTo(px, cy + 6)
        ctx.lineTo(px - 6, cy)
        ctx.closePath()
        ctx.fill()
      }

      // Playhead
      const ph = Math.round(x(current)) + 0.5
      ctx.fillStyle = C.accent
      ctx.fillRect(ph - 0.5, RULER_H - 2, 2, size.h)
      const label = String(current)
      const lw = Math.max(22, ctx.measureText(label).width + 12)
      ctx.beginPath()
      ctx.roundRect(ph - lw / 2, 3, lw, RULER_H - 6, 4)
      ctx.fill()
      ctx.fillStyle = '#fff'
      ctx.font = '600 11px system-ui, sans-serif'
      ctx.fillText(label, ph, RULER_H / 2)
    }
    drawRef.current = draw

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      const isFirst = size.w === 0
      size.w = wrap.clientWidth
      size.h = wrap.clientHeight
      canvas.width = size.w * dpr
      canvas.height = size.h * dpr
      canvas.style.width = `${size.w}px`
      canvas.style.height = `${size.h}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (isFirst || !viewRef.current) fitView()
      draw()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(wrap)
    resize()

    // Redraw on any timeline change, without re-rendering React.
    const unsubscribe = useTimelineStore.subscribe(draw)

    // Dragging a key (diamond row) moves the selection's keys at that frame; elsewhere scrubs.
    let keyDrag: { from: number; to: number; id: string } | null = null
    const keyAt = (e: PointerEvent): number | null => {
      const view = viewRef.current
      if (!view) return null
      const rect = canvas.getBoundingClientRect()
      const cy = RULER_H + Math.min(28, (size.h - RULER_H) / 2)
      if (Math.abs(e.clientY - rect.top - cy) > 9) return null
      const px = e.clientX - rect.left
      let best: number | null = null
      for (const k of useTimelineStore.getState().keyframes) {
        const kx = LEFT_PAD + (k - view.offset) * view.ppf
        if (Math.abs(kx - px) <= 7 && (best === null || Math.abs(kx - px) < Math.abs(LEFT_PAD + (best - view.offset) * view.ppf - px))) best = k
      }
      return best
    }
    const frameAtClient = (clientX: number) => {
      const view = viewRef.current!
      return Math.max(0, Math.round(view.offset + (clientX - canvas.getBoundingClientRect().left - LEFT_PAD) / view.ppf))
    }

    // Scrubbing
    let scrubbing = false
    const scrubTo = (clientX: number) => {
      const view = viewRef.current
      if (!view) return
      const px = clientX - canvas.getBoundingClientRect().left
      useTimelineStore.getState().setCurrent(view.offset + (px - LEFT_PAD) / view.ppf)
    }
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      const key = keyAt(e)
      if (key !== null) {
        keyDrag = { from: key, to: key, id: `keys:${performance.now()}` }
        canvas.setPointerCapture(e.pointerId)
        useTimelineStore.getState().pause()
        useTimelineStore.getState().setCurrent(key)
        return
      }
      scrubbing = true
      canvas.setPointerCapture(e.pointerId)
      useTimelineStore.getState().pause()
      scrubTo(e.clientX)
    }
    const onMove = (e: PointerEvent) => {
      if (keyDrag) {
        // The playhead shows where the key will land; the move happens on release
        // (moving live would wipe the keys it passes over).
        keyDrag.to = frameAtClient(e.clientX)
        useTimelineStore.getState().setCurrent(keyDrag.to)
        return
      }
      if (scrubbing) scrubTo(e.clientX)
      canvas.style.cursor = keyAt(e) !== null ? 'ew-resize' : ''
    }
    const onUp = (e: PointerEvent) => {
      if (keyDrag && keyDrag.to !== keyDrag.from) moveSelectionKeys(keyDrag.from, keyDrag.to, keyDrag.id)
      keyDrag = null
      scrubbing = false
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
    }

    // Zoom (Ctrl+wheel, around the cursor) and pan (wheel)
    const onWheel = (e: WheelEvent) => {
      const view = viewRef.current
      if (!view) return
      e.preventDefault()
      const px = e.clientX - canvas.getBoundingClientRect().left
      if (e.ctrlKey) {
        const anchor = view.offset + (px - LEFT_PAD) / view.ppf
        const ppf = Math.min(80, Math.max(0.5, view.ppf * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
        viewRef.current = { ppf, offset: anchor - (px - LEFT_PAD) / ppf }
      } else {
        const delta = (e.deltaX || e.deltaY) / view.ppf
        viewRef.current = { ...view, offset: view.offset + delta }
      }
      draw()
    }
    const onDouble = () => {
      fitView()
      draw()
    }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('dblclick', onDouble)
    window.addEventListener(TIMELINE_FIT_EVENT, onDouble)
    const onTheme = () => {
      C = timelinePalette()
      draw()
    }
    window.addEventListener(THEME_EVENT, onTheme)

    return () => {
      observer.disconnect()
      unsubscribe()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('wheel', onWheel)
      canvas.removeEventListener('dblclick', onDouble)
      window.removeEventListener(TIMELINE_FIT_EVENT, onDouble)
      window.removeEventListener(THEME_EVENT, onTheme)
    }
  }, [])

  return (
    <div ref={wrapRef} className="timeline-canvas">
      <canvas ref={canvasRef} />
    </div>
  )
}
