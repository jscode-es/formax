'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@kivora/nextjs'
import { AppSelect } from '@/components/ui/AppSelect'
import { ANIM_PROPERTIES, evaluateTrack, type AnimProperty, type Easing, type Interpolation, type Keyframe } from '@/core/animation/animation'
import { editKeys } from '@/core/commands/animation-commands'
import { canvasPalette, THEME_EVENT } from '@/engine/theme/palette'
import { curveNode } from '@/lib/animation/animation-mode'
import { useDocumentStore } from '@/stores/document-store'
import { useTimelineStore } from '@/stores/timeline-store'

const AXES = ['x', 'y', 'z'] as const
const AXIS_COLOR = ['#ef7b7b', '#8fd47e', '#7ea6ef']
const LEFT = 44
const PAD = 14
const RAD = 180 / Math.PI

type Channel = `${AnimProperty}.${(typeof AXES)[number]}`
interface Picked {
  prop: AnimProperty
  axis: number
  frame: number
}

/** Rotations are shown in degrees; the document keeps radians. */
const shown = (prop: AnimProperty, v: number) => (prop === 'rotation' ? v * RAD : v)
const stored = (prop: AnimProperty, v: number) => (prop === 'rotation' ? v / RAD : v)

/**
 * Curve editor (B12.2): every animated component of the selected object as a curve over frames.
 * Drag a key vertically to change its value; pick a key to change its interpolation and easing.
 */
export function CurveEditor() {
  const { t } = useTranslation()
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hidden, setHidden] = useState<Set<Channel>>(new Set())
  const [picked, setPicked] = useState<Picked | null>(null)
  const nodeId = useDocumentStore(() => curveNode())
  const tracks = useDocumentStore((s) => (nodeId ? s.history.present.scene.animation?.tracks[nodeId] : undefined))
  // The imperative canvas reads these through refs (synced after each render).
  const hiddenRef = useRef(hidden)
  const pickedRef = useRef(picked)

  useEffect(() => {
    const wrap = wrapRef.current, canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!wrap || !canvas || !ctx) return
    let palette = canvasPalette()
    const size = { w: 0, h: 0 }
    let range = { f0: 0, f1: 100, v0: -1, v1: 1 }

    const visible = (): { prop: AnimProperty; axis: number; keys: readonly Keyframe[] }[] => {
      const id = curveNode()
      const tr = id ? useDocumentStore.getState().history.present.scene.animation?.tracks[id] : undefined
      const out: { prop: AnimProperty; axis: number; keys: readonly Keyframe[] }[] = []
      for (const prop of ANIM_PROPERTIES) {
        const keys = tr?.[prop]
        if (!keys?.length) continue
        AXES.forEach((a, axis) => {
          if (!hiddenRef.current.has(`${prop}.${a}`)) out.push({ prop, axis, keys })
        })
      }
      return out
    }

    const fit = () => {
      const ch = visible()
      const { start, end } = useTimelineStore.getState()
      let f0 = Infinity, f1 = -Infinity, v0 = Infinity, v1 = -Infinity
      for (const c of ch) {
        for (const k of c.keys) {
          f0 = Math.min(f0, k.frame)
          f1 = Math.max(f1, k.frame)
          const v = shown(c.prop, k.value[c.axis]!)
          v0 = Math.min(v0, v)
          v1 = Math.max(v1, v)
        }
      }
      if (!isFinite(f0)) [f0, f1] = [start, end]
      if (f1 - f0 < 10) f1 = f0 + 10
      if (!isFinite(v0)) [v0, v1] = [-1, 1]
      const m = Math.max(0.1, (v1 - v0) * 0.15)
      range = { f0: f0 - (f1 - f0) * 0.05, f1: f1 + (f1 - f0) * 0.05, v0: v0 - m, v1: v1 + m }
    }

    const X = (f: number) => LEFT + ((f - range.f0) / (range.f1 - range.f0)) * (size.w - LEFT - PAD)
    const Y = (v: number) => PAD + (1 - (v - range.v0) / (range.v1 - range.v0)) * (size.h - 2 * PAD)
    const V = (py: number) => range.v0 + (1 - (py - PAD) / (size.h - 2 * PAD)) * (range.v1 - range.v0)

    const draw = () => {
      if (!size.w) return
      ctx.clearRect(0, 0, size.w, size.h)
      ctx.fillStyle = palette.panel
      ctx.fillRect(0, 0, size.w, size.h)
      // Value grid with labels.
      ctx.font = '10px system-ui, sans-serif'
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      const span = range.v1 - range.v0
      const step = Math.pow(10, Math.floor(Math.log10(span / 4)))
      const nice = [1, 2, 5, 10].map((m) => m * step).find((s) => span / s <= 6) ?? step * 10
      for (let v = Math.ceil(range.v0 / nice) * nice; v <= range.v1; v += nice) {
        const y = Math.round(Y(v)) + 0.5
        ctx.strokeStyle = Math.abs(v) < nice / 2 ? palette.tileGrid : palette.border
        ctx.beginPath()
        ctx.moveTo(LEFT, y)
        ctx.lineTo(size.w, y)
        ctx.stroke()
        ctx.fillStyle = palette.text
        ctx.fillText(String(+v.toFixed(3)), LEFT - 6, y)
      }
      // Playhead.
      const cur = useTimelineStore.getState().current
      ctx.fillStyle = palette.accent
      ctx.fillRect(Math.round(X(cur)), 0, 1, size.h)
      // Curves (sampled per pixel column) and keys.
      for (const c of visible()) {
        ctx.strokeStyle = AXIS_COLOR[c.axis]!
        ctx.globalAlpha = c.prop === 'position' ? 1 : c.prop === 'rotation' ? 0.85 : 0.7
        ctx.setLineDash(c.prop === 'scale' ? [4, 3] : c.prop === 'rotation' ? [8, 3] : [])
        ctx.beginPath()
        for (let px = LEFT; px <= size.w - PAD; px += 2) {
          const f = range.f0 + ((px - LEFT) / (size.w - LEFT - PAD)) * (range.f1 - range.f0)
          const v = evaluateTrack(c.keys, f)
          const y = Y(shown(c.prop, v ? v[c.axis]! : 0))
          if (px === LEFT) ctx.moveTo(px, y)
          else ctx.lineTo(px, y)
        }
        ctx.stroke()
        ctx.setLineDash([])
        ctx.globalAlpha = 1
        for (const k of c.keys) {
          const p = pickedRef.current
          const sel = p && p.prop === c.prop && p.axis === c.axis && p.frame === k.frame
          ctx.fillStyle = sel ? palette.keyCurrent : AXIS_COLOR[c.axis]!
          ctx.beginPath()
          ctx.arc(X(k.frame), Y(shown(c.prop, k.value[c.axis]!)), sel ? 5 : 3.5, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      size.w = wrap.clientWidth
      size.h = wrap.clientHeight
      canvas.width = size.w * dpr
      canvas.height = size.h * dpr
      canvas.style.width = `${size.w}px`
      canvas.style.height = `${size.h}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      draw()
    }

    const hit = (e: PointerEvent): (Picked & { keys: readonly Keyframe[] }) | null => {
      const r = canvas.getBoundingClientRect()
      const px = e.clientX - r.left, py = e.clientY - r.top
      let best: (Picked & { keys: readonly Keyframe[] }) | null = null
      let bestD = 8
      for (const c of visible()) {
        for (const k of c.keys) {
          const d = Math.hypot(X(k.frame) - px, Y(shown(c.prop, k.value[c.axis]!)) - py)
          if (d < bestD) {
            bestD = d
            best = { prop: c.prop, axis: c.axis, frame: k.frame, keys: c.keys }
          }
        }
      }
      return best
    }

    let drag: { picked: Picked; id: string; node: string } | null = null
    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      const h = hit(e)
      const node = curveNode()
      if (!h || !node) {
        // Click on empty space scrubs the playhead.
        const r = canvas.getBoundingClientRect()
        const f = range.f0 + ((e.clientX - r.left - LEFT) / (size.w - LEFT - PAD)) * (range.f1 - range.f0)
        useTimelineStore.getState().setCurrent(f)
        return
      }
      setPicked({ prop: h.prop, axis: h.axis, frame: h.frame })
      useTimelineStore.getState().setCurrent(h.frame)
      drag = { picked: h, id: `curve:${performance.now()}`, node }
      canvas.setPointerCapture(e.pointerId)
    }
    const onMove = (e: PointerEvent) => {
      if (!drag) return
      const r = canvas.getBoundingClientRect()
      const v = stored(drag.picked.prop, V(e.clientY - r.top))
      const key = useDocumentStore.getState().history.present.scene.animation?.tracks[drag.node]?.[drag.picked.prop]?.find((k) => k.frame === drag!.picked.frame)
      if (!key) return
      const value = [...key.value] as [number, number, number]
      value[drag.picked.axis] = +v.toFixed(5)
      useDocumentStore.getState().execute(editKeys([{ nodeId: drag.node, prop: drag.picked.prop, frame: drag.picked.frame, patch: { value } }], drag.id))
    }
    const onUp = (e: PointerEvent) => {
      if (drag && canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId)
      // Refit only after the drag, so the curve does not run away from the cursor.
      if (drag) fit()
      drag = null
      draw()
    }
    const onDouble = () => {
      fit()
      draw()
    }
    const onTheme = () => {
      palette = canvasPalette()
      draw()
    }

    fit()
    const observer = new ResizeObserver(resize)
    observer.observe(wrap)
    resize()
    const unsubs = [
      useDocumentStore.subscribe((s, prev) => {
        if (s.history.present.scene.animation !== prev.history.present.scene.animation || s.selection !== prev.selection) {
          if (!drag) fit()
          draw()
        }
      }),
      useTimelineStore.subscribe((s, prev) => s.current !== prev.current && draw()),
    ]
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('dblclick', onDouble)
    window.addEventListener(THEME_EVENT, onTheme)
    const redraw = () => {
      fit()
      draw()
    }
    wrap.addEventListener('formax:curves-redraw', redraw)
    return () => {
      observer.disconnect()
      unsubs.forEach((u) => u())
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('dblclick', onDouble)
      window.removeEventListener(THEME_EVENT, onTheme)
      wrap.removeEventListener('formax:curves-redraw', redraw)
    }
  }, [])

  // Channel toggles / selection change: repaint.
  useEffect(() => {
    hiddenRef.current = hidden
    pickedRef.current = picked
    wrapRef.current?.dispatchEvent(new Event('formax:curves-redraw'))
  }, [hidden, picked, nodeId])

  const key = picked && tracks?.[picked.prop]?.find((k) => k.frame === picked.frame)
  const setInterp = (patch: { interp?: Interpolation; easing?: Easing }) => {
    if (!picked || !nodeId) return
    useDocumentStore.getState().execute(editKeys([{ nodeId, prop: picked.prop, frame: picked.frame, patch }]))
  }
  const easings: Easing[] = ['auto', 'easeIn', 'easeOut', 'easeInOut']

  return (
    <div className="curve-editor">
      <div className="curve-channels">
        {!nodeId || !tracks ? (
          <p className="option-note">{t('curves.empty')}</p>
        ) : (
          ANIM_PROPERTIES.filter((p) => tracks[p]?.length).map((prop) => (
            <div key={prop} className="curve-channel-group">
              <span>{t(`curves.props.${prop}`)}</span>
              {AXES.map((a, i) => {
                const ch = `${prop}.${a}` as Channel
                const on = !hidden.has(ch)
                return (
                  <button
                    key={a}
                    type="button"
                    className={on ? 'curve-channel on' : 'curve-channel'}
                    style={{ color: on ? AXIS_COLOR[i] : undefined }}
                    aria-pressed={on}
                    onClick={() => setHidden((s) => {
                      const n = new Set(s)
                      if (n.has(ch)) n.delete(ch)
                      else n.add(ch)
                      return n
                    })}
                  >
                    {a.toUpperCase()}
                  </button>
                )
              })}
            </div>
          ))
        )}
        {key && (
          <div className="curve-key">
            <span className="option-label">{t('curves.key', { frame: key.frame })}</span>
            <div className="curve-interp">
              {(['bezier', 'linear', 'constant'] as Interpolation[]).map((i) => (
                <Button key={i} size="sm" variant={key.interp === i ? 'default' : 'ghost'} onClick={() => setInterp({ interp: i })}>
                  {t(`options.choices.${i}`)}
                </Button>
              ))}
            </div>
            <AppSelect
              aria-label={t('options.fields.easing')}
              isSearchable={false}
              options={easings.map((e) => ({ value: e, label: t(`options.choices.${e}`) }))}
              value={{ value: key.easing, label: t(`options.choices.${key.easing}`) }}
              onChange={(o) => o && setInterp({ easing: o.value as Easing })}
              menuPlacement="auto"
            />
          </div>
        )}
      </div>
      <div ref={wrapRef} className="curve-canvas">
        <canvas ref={canvasRef} />
      </div>
    </div>
  )
}
