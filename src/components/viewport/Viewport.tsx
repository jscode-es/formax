'use client'

import { Box, Camera, Circle, Globe, Grid3x3, Image, Lightbulb, Maximize, MousePointer2, Rainbow, type LucideIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@kivora/nextjs'
import { IconButton } from '@/components/ui/IconButton'
import { setTransform } from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import { ViewportEngine, type GizmoMode } from '@/engine/viewport/viewport-engine'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useSceneStore } from '@/stores/scene-store'
import { useToolStore } from '@/stores/tool-store'
import { SHADING_MODES, useViewportStore, type ShadingMode } from '@/stores/viewport-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

const SHADING_ICONS: Record<ShadingMode, LucideIcon> = {
  wireframe: Globe,
  solid: Circle,
  normals: Rainbow,
  texture: Image,
  lit: Lightbulb,
}

/** Modeling tool → gizmo. */
const TOOL_GIZMO: Record<string, GizmoMode> = { move: 'translate', rotate: 'rotate', scale: 'scale' }

/** Reads the gizmo configuration from app state (active tool + Modeling › Pivot & snapping options). */
function gizmoConfig() {
  const workspace = useWorkspaceStore.getState().active
  const tool = useToolStore.getState().active.modeling
  const values = useOptionsStore.getState().values
  const mode = workspace === 'modeling' && tool ? (TOOL_GIZMO[tool] ?? null) : null
  const space = values['modeling.orientation'] === 'local' ? 'local' : 'world'
  const snap = values['modeling.snap'] === true ? Number(values['modeling.snapIncrement'] ?? 0.25) : null
  return { mode, space, snap } as const
}

/** Central 3D viewport. All Three.js work lives in ViewportEngine (src/engine); this wires it to app state. */
export function Viewport() {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<ViewportEngine | null>(null)
  const stats = useSceneStore((s) => s.stats)
  const shading = useViewportStore((s) => s.shading)
  const grid = useViewportStore((s) => s.grid)
  const orthographic = useViewportStore((s) => s.orthographic)
  const setShading = useViewportStore((s) => s.setShading)
  const toggleGrid = useViewportStore((s) => s.toggleGrid)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const engine = new ViewportEngine(container, {
      onPick: (id, additive) => useDocumentStore.getState().select(id, additive ? 'toggle' : 'replace'),
      onTransform: (id, transform, dragId) => useDocumentStore.getState().execute(setTransform(id, transform, `gizmo:${dragId}`)),
    })
    engineRef.current = engine

    const doc = useDocumentStore.getState()
    engine.setDocument(doc.history.present.scene)
    engine.setSelection(doc.selection.ids, doc.selection.activeId)
    const view = useViewportStore.getState()
    engine.setShading(view.shading)
    engine.setGrid(view.grid)
    engine.setOrthographic(view.orthographic)
    const applyGizmo = () => {
      const g = gizmoConfig()
      engine.setGizmo(g.mode, g.space, g.snap)
    }
    applyGizmo()

    const unsubs = [
      useDocumentStore.subscribe((s, prev) => {
        if (s.history.present.scene !== prev.history.present.scene) engine.setDocument(s.history.present.scene)
        if (s.selection !== prev.selection || s.history.present.scene !== prev.history.present.scene) {
          engine.setSelection(s.selection.ids, s.selection.activeId)
        }
      }),
      useViewportStore.subscribe((s, prev) => {
        if (s.shading !== prev.shading) engine.setShading(s.shading)
        if (s.grid !== prev.grid) engine.setGrid(s.grid)
        if (s.orthographic !== prev.orthographic) engine.setOrthographic(s.orthographic)
      }),
      useToolStore.subscribe(applyGizmo),
      useWorkspaceStore.subscribe(applyGizmo),
      useOptionsStore.subscribe(applyGizmo),
      coreEvents.on('viewport:frame', ({ nodeIds }) => engine.frame(nodeIds)),
      coreEvents.on('viewport:view', ({ preset }) => engine.viewFrom(preset)),
      coreEvents.on('viewport:projection', ({ orthographic: o }) => {
        const vs = useViewportStore.getState()
        vs.setOrthographic(o ?? !vs.orthographic)
      }),
    ]

    return () => {
      unsubs.forEach((u) => u())
      engine.dispose()
      engineRef.current = null
    }
  }, [])

  const screenshot = () => {
    const url = engineRef.current?.screenshot()
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = 'formax-viewport.png'
    a.click()
  }

  return (
    <div className="viewport">
      <div ref={containerRef} className="viewport-canvas" />

      <div className="viewport-info">
        <span>{t('viewport.vertices', { count: stats.vertices })}</span>
        <span>{t('viewport.triangles', { count: stats.faces })}</span>
        <span>{t(orthographic ? 'viewport.orthographic' : 'viewport.perspective')}</span>
      </div>

      <div className="viewport-toolbar" role="toolbar" aria-label={t('viewport.toolbar')}>
        <IconButton
          icon={Maximize}
          label={t('menu.frameSelection')}
          shortcut="F"
          onClick={() => coreEvents.emit('viewport:frame', { nodeIds: useDocumentStore.getState().selection.ids })}
        />
        <IconButton
          icon={Box}
          label={t('menu.toggleProjection')}
          shortcut="Num 5"
          active={orthographic}
          onClick={() => coreEvents.emit('viewport:projection', {})}
        />
        <IconButton icon={Camera} label={t('viewport.screenshot')} onClick={screenshot} />
        <IconButton icon={Grid3x3} label={t('viewport.grid')} active={grid} onClick={toggleGrid} />

        <span className="viewport-toolbar-divider" />

        <div className="viewport-shading" role="radiogroup" aria-label={t('viewport.shading.label')}>
          {SHADING_MODES.map((mode) => (
            <IconButton
              key={mode}
              icon={SHADING_ICONS[mode]}
              label={t(`viewport.shading.${mode}`)}
              active={shading === mode}
              onClick={() => setShading(mode)}
            />
          ))}
        </div>
      </div>

      <p className="viewport-hint">
        <Icon icon={MousePointer2} size={11} />
        {t('viewport.hint')}
      </p>
    </div>
  )
}
