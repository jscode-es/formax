'use client'

import { ArrowDownToLine, Box, Camera, ChartScatter, Circle, Grid2x2, CircleDot, Globe, Grid3x3, Image, Lightbulb, Magnet, Maximize, Minus, Move3d, MousePointer2, PenTool, Rotate3d, Scale3d, Rainbow, ScanEye, Square, type LucideIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { Icon } from '@kivora/nextjs'
import { useSettingsStore } from '@/stores/settings-store'
import { ACCENTS } from '@/lib/settings/schema'
import { executeCommand } from '@/lib/commands/app-commands'
import { shortcutFor } from '@/lib/keymap/keymap'
import { THEME_EVENT } from '@/engine/theme/palette'
import { IconButton } from '@/components/ui/IconButton'
import { GenerationOverlay } from './GenerationOverlay'
import { TextureSyncBanner } from './TextureSyncBanner'
import { transformCommand } from '@/lib/animation/animation-mode'
import { useAnimationStore } from '@/stores/animation-store'
import { coreEvents } from '@/core/events/emitter'
import { ViewportEngine, type EditState, type GizmoMode } from '@/engine/viewport/viewport-engine'
import { knifeAlong, selectElement, selectElements, setSelectMode, toggleEditMode, translateSelection } from '@/lib/edit/edit-mode'
import { markSculptStroke } from '@/lib/sculpt/sculpt-mode'
import { useDocumentStore } from '@/stores/document-store'
import { useEditStore } from '@/stores/edit-store'
import { useOptionsStore } from '@/stores/options-store'
import { useSceneStore } from '@/stores/scene-store'
import { usePaintStore } from '@/stores/paint-store'
import { useWeightPaintStore } from '@/stores/weight-paint-store'
import { useSeamStore } from '@/stores/seam-store'
import { useRetopoStore } from '@/stores/retopo-store'
import { useCompareStore } from '@/stores/compare-store'
import { useMeshReportStore } from '@/stores/mesh-report-store'
import { ikDrag } from '@/lib/rig/ik'
import { useSculptStore } from '@/stores/sculpt-store'
import { useToolStore } from '@/stores/tool-store'
import { SHADING_MODES, useViewportStore, type ShadingMode } from '@/stores/viewport-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

const SHADING_ICONS: Record<ShadingMode, LucideIcon> = {
  points: ChartScatter,
  uv: Grid2x2,
  wireframe: Globe,
  solid: Circle,
  normals: Rainbow,
  texture: Image,
  lit: Lightbulb,
}

/** Modeling tool → gizmo. */
const TOOL_GIZMO: Record<string, GizmoMode> = { move: 'translate', rotate: 'rotate', scale: 'scale' }
/** Workspaces that always show a gizmo (move when nothing else is picked), so the toolbar has no Select there. */
const ALWAYS_GIZMO = new Set<string>(['rigging', 'animation'])
const TRANSFORM_TOOLS = [
  ['select', MousePointer2, 'W'],
  ['move', Move3d, 'G'],
  ['rotate', Rotate3d, 'R'],
  ['scale', Scale3d, 'S'],
] as const

/** Reads the gizmo configuration from app state (active tool + Modeling › Pivot & snapping options). */
/** Edit-store → engine edit state. */
function editState(): EditState | null {
  const e = useEditStore.getState()
  return e.active && e.nodeId && e.mesh && e.faceOfTriangle
    ? { nodeId: e.nodeId, mesh: e.mesh, mode: e.mode, selection: e.selection, faceOfTriangle: e.faceOfTriangle }
    : null
}

function gizmoConfig() {
  const workspace = useWorkspaceStore.getState().active
  const tool = useToolStore.getState().active.modeling
  const values = useOptionsStore.getState().values
  // Modeling: its transform tools. Animation and Rigging also need to move/pose things:
  // posing a bone rotates it; otherwise the last Modeling transform tool (move by default).
  let mode: GizmoMode = workspace === 'modeling' && tool ? (TOOL_GIZMO[tool] ?? null) : null
  const rigTool = useToolStore.getState().active.rigging
  const retopoTool = useToolStore.getState().active.retopology
  const picked = tool ? (TOOL_GIZMO[tool] ?? null) : null
  const retopoDrawing = retopoTool === 'drawQuads' || retopoTool === 'strip' || retopoTool === 'tweak' || retopoTool === 'relax' || retopoTool === 'snapToSurface'
  if (workspace === 'rigging' && rigTool === 'weightPaint') mode = picked // the brush owns the pointer unless a transform is picked
  else if (workspace === 'rigging' && rigTool === 'poseBone') mode = 'rotate'
  else if (workspace === 'rigging' || workspace === 'animation') mode = picked || 'translate'
  else if (workspace === 'retopology' && retopoDrawing) mode = picked
  // Any other workspace: the transform picked in the viewport toolbar (none with Select), next
  // to its own tools; a press on a gizmo handle never reaches a brush (see gizmo-press.ts).
  else if (workspace !== 'modeling') mode = picked
  const space = values['modeling.orientation'] === 'local' ? 'local' : 'world'
  const snap = values['modeling.snap'] === true ? Number(values['modeling.snapIncrement'] ?? 0.25) : null
  const snapTo = (['vertex', 'edge', 'face'] as const).find((v) => v === values['modeling.snapTo']) ?? 'increment'
  return { mode, space, snap, snapTo } as const
}

/** Central 3D viewport. All Three.js work lives in ViewportEngine (src/engine); this wires it to app state. */
/** `paused`: another editor covers the 3D view (Design 2D); it stops drawing until shown again. */
export function Viewport({ paused = false }: { paused?: boolean }) {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<ViewportEngine | null>(null)
  const stats = useSceneStore((s) => s.stats)
  const shading = useViewportStore((s) => s.shading)
  const grid = useViewportStore((s) => s.grid)
  const orthographic = useViewportStore((s) => s.orthographic)
  const setShading = useViewportStore((s) => s.setShading)
  const toggleGrid = useViewportStore((s) => s.toggleGrid)
  const xray = useViewportStore((s) => s.xray)
  const toggleXray = useViewportStore((s) => s.toggleXray)
  const editActive = useEditStore((s) => s.active)
  const editMode = useEditStore((s) => s.mode)
  const editCount = useEditStore((s) => s.selection.length)
  const hasSelection = useDocumentStore((s) => s.selection.ids.length > 0)
  const activeWorkspace = useWorkspaceStore((s) => s.active)
  const modelingTool = useToolStore((s) => s.active.modeling ?? 'select')
  const snapOn = useOptionsStore((s) => s.values['modeling.snap'] === true)
  const snapTo = useOptionsStore((s) => (s.values['modeling.snapTo'] as string | undefined) ?? 'increment')
  const sculpting = useSculptStore((s) => s.binding !== null)
  const sculptStats = useSculptStore((s) => s.stats)
  const sculptTris = useSculptStore((s) => s.triangles)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const engine = new ViewportEngine(container, {
      onPick: (id, additive) => useDocumentStore.getState().select(id, additive ? 'toggle' : 'replace'),
      // Through lib/animation: keys the edit on animated nodes or with auto-key.
      onTransform: (id, transform, dragId) => {
        // IK tool: dragging a bone turns its parent chain instead of moving it.
        if (ikDrag(id, transform, dragId)) engineRef.current?.resetObject(id)
        else useDocumentStore.getState().execute(transformCommand([{ id, transform }], `gizmo:${dragId}`))
      },
      onTransformMany: (items, dragId) => useDocumentStore.getState().execute(transformCommand(items, `gizmo:${dragId}`)),
      onEditPick: (id, additive) => selectElement(id, additive),
      onBoxSelect: (ids, additive) => useDocumentStore.getState().selectMany(ids, additive ? 'add' : 'replace'),
      onEditBoxSelect: (ids, additive) => selectElements(ids, additive),
      onKnife: (path, mvp, view) => knifeAlong(path, mvp, view),
      onEditTranslate: (delta, dragId) => translateSelection(delta, dragId),
      onSculptStroke: () => markSculptStroke(),
      onSculptStats: (stats) => useSculptStore.setState({ stats }),
      onEnvironmentError: (name) => toast.error(i18n.t('render.hdriFailed', { name })),
    })
    engineRef.current = engine

    const doc = useDocumentStore.getState()
    engine.setDocument(doc.history.present.scene)
    engine.setSelection(doc.selection.ids, doc.selection.activeId)
    engine.setSculpt(useSculptStore.getState().binding)
    engine.setPaint(usePaintStore.getState().binding)
    engine.setWeightPaint(useWeightPaintStore.getState().binding)
    engine.setSeams(useSeamStore.getState().binding)
    engine.setRetopo(useRetopoStore.getState().binding)
    const applyHeatmap = () => {
      const { entry, showHeatmap } = useCompareStore.getState()
      const scene = useDocumentStore.getState().history.present.scene
      const node = entry ? scene.nodes[entry.nodeId] : undefined
      // Only while the measured mesh is unchanged and Retopology is open.
      const fresh = entry && node?.kind === 'mesh' && scene.meshes[node.meshId] === entry.mesh
      engine.setHeatmap(fresh && showHeatmap && useWorkspaceStore.getState().active === 'retopology' ? { nodeId: entry.nodeId, positions: entry.mesh.positions, indices: entry.mesh.indices, values: entry.distances, max: entry.stats.hausdorff } : null)
    }
    applyHeatmap()
    // Print 3D › Checks: problem markers of the analysed active mesh while it is unchanged (B10.5).
    const applyProblems = () => {
      const reports = useMeshReportStore.getState()
      const doc = useDocumentStore.getState()
      const scene = doc.history.present.scene
      const id = doc.selection.activeId
      const node = id ? scene.nodes[id] : undefined
      const entry = id ? reports.reports[id] : undefined
      const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
      const fresh = !!entry && !!mesh && entry.mesh === mesh
      const hasIssues = !!entry && (!entry.report.watertight || entry.report.degenerateTriangles > 0)
      const show = reports.showProblems && useWorkspaceStore.getState().active === 'print-3d' && fresh && hasIssues
      engine.setProblems(show && id && mesh ? { nodeId: id, markers: reports.markersFor(mesh) } : null)
    }
    applyProblems()
    engine.setPose(useAnimationStore.getState().pose)
    const view = useViewportStore.getState()
    engine.setShading(view.shading)
    engine.setGrid(view.grid)
    engine.setXray(view.xray)
    {
      const o = useOptionsStore.getState().values
      engine.setEnvironment((o['render.environmentLight'] as boolean | undefined) ?? true, (o['render.environmentIntensity'] as number | undefined) ?? 0.6, (o['render.environmentRotation'] as number | undefined) ?? 0)
    }
    engine.setOrthographic(view.orthographic)
    engine.setSelectionColor(ACCENTS[useSettingsStore.getState().values.accent])
    engine.applyTheme()
    const onTheme = () => engine.applyTheme()
    window.addEventListener(THEME_EVENT, onTheme)
    const applyGizmo = () => {
      const g = gizmoConfig()
      engine.setGizmo(g.mode, g.space, g.snap, g.snapTo)
    }
    applyGizmo()

    const unsubs = [
      useDocumentStore.subscribe((s, prev) => {
        if (s.history.present.scene !== prev.history.present.scene) {
          engine.setDocument(s.history.present.scene)
          engine.setEdit(editState())
        }
        if (s.selection !== prev.selection || s.history.present.scene !== prev.history.present.scene) {
          engine.setSelection(s.selection.ids, s.selection.activeId)
        }
      }),
      useViewportStore.subscribe((s, prev) => {
        // 30 fps while local AI inference runs: smooth enough, and the GPU is left to the model.
        if (s.busyInference !== prev.busyInference) engine.setFrameCap(s.busyInference > 0 ? 30 : null)
        if (s.shading !== prev.shading) engine.setShading(s.shading)
        if (s.grid !== prev.grid) engine.setGrid(s.grid)
        if (s.xray !== prev.xray) engine.setXray(s.xray)
        if (s.orthographic !== prev.orthographic) engine.setOrthographic(s.orthographic)
      }),
      useEditStore.subscribe(() => engine.setEdit(editState())),
      useSettingsStore.subscribe((s, prev) => {
        if (s.values.accent !== prev.values.accent) engine.setSelectionColor(ACCENTS[s.values.accent])
      }),
      useAnimationStore.subscribe((s, prev) => {
        if (s.pose !== prev.pose) engine.setPose(s.pose)
      }),
      usePaintStore.subscribe((s, prev) => {
        if (s.binding !== prev.binding) engine.setPaint(s.binding)
        else if (s.revision !== prev.revision) engine.paintRefresh(s.changed)
      }),
      useCompareStore.subscribe(applyHeatmap),
      useMeshReportStore.subscribe((s, prev) => {
        if (s.reports !== prev.reports || s.showProblems !== prev.showProblems) applyProblems()
      }),
      useWorkspaceStore.subscribe(applyProblems),
      useWorkspaceStore.subscribe(applyHeatmap),
      useDocumentStore.subscribe((s, prev) => {
        if (s.history.present.scene !== prev.history.present.scene) applyHeatmap()
        if (s.history.present.scene !== prev.history.present.scene || s.selection !== prev.selection) applyProblems()
      }),
      useRetopoStore.subscribe((s, prev) => {
        if (s.binding !== prev.binding) engine.setRetopo(s.binding)
      }),
      useSeamStore.subscribe((s, prev) => {
        if (s.binding !== prev.binding) engine.setSeams(s.binding)
      }),
      useWeightPaintStore.subscribe((s, prev) => {
        if (s.binding !== prev.binding) engine.setWeightPaint(s.binding)
        else if (s.revision !== prev.revision) engine.weightRefresh(s.changed)
      }),
      useSculptStore.subscribe((s, prev) => {
        if (s.binding !== prev.binding) engine.setSculpt(s.binding)
        else if (s.revision !== prev.revision) engine.sculptRefresh(s.changed)
      }),
      useToolStore.subscribe(applyGizmo),
      useWorkspaceStore.subscribe(applyGizmo),
      useOptionsStore.subscribe(applyGizmo),
      coreEvents.on('viewport:frame', ({ nodeIds }) => engine.frame(nodeIds)),
      coreEvents.on('viewport:view', ({ preset }) => engine.viewFrom(preset)),
      coreEvents.on('viewport:camera', ({ resolve }) => resolve(engine.viewTransform())),
      coreEvents.on('viewport:knife', () => {
        if (engine.startKnife()) toast.info(i18n.t('edit.knifeHint'))
      }),
      coreEvents.on('render:still', ({ request, onProgress, signal, accept, resolve }) => {
        accept()
        engine.render(request, onProgress, signal).then(resolve, (err: unknown) => {
          console.error(err)
          resolve(null)
        })
      }),
      useOptionsStore.subscribe((s, prev) => {
        const on = s.values['render.environmentLight'], k = s.values['render.environmentIntensity'], r = s.values['render.environmentRotation']
        if (on !== prev.values['render.environmentLight'] || k !== prev.values['render.environmentIntensity'] || r !== prev.values['render.environmentRotation']) engine.setEnvironment((on as boolean | undefined) ?? true, (k as number | undefined) ?? 0.6, (r as number | undefined) ?? 0)
      }),
      coreEvents.on('viewport:review-views', ({ nodeIds, views, size, modes, resolve }) => {
        engine.renderReviewViews(nodeIds, { views, size, modes }).then(resolve, (err: unknown) => {
          console.error(err)
          resolve(null)
        })
      }),
      coreEvents.on('viewport:capture', ({ resolve }) => {
        // Wait one frame so the latest document / camera change is on screen.
        requestAnimationFrame(() => resolve(engine.screenshot()))
      }),
      coreEvents.on('ai:preview', (ev) => {
        if (ev.phase === 'start') engine.previewStart()
        else if (ev.phase === 'progress') engine.previewProgress(ev.progress)
        else if (ev.phase === 'points') engine.previewPoints(ev.positions, ev.colors)
        else if (ev.phase === 'finish') engine.previewFinish(ev.nodeIds)
        else engine.previewClear()
      }),
      coreEvents.on('viewport:projection', ({ orthographic: o }) => {
        const vs = useViewportStore.getState()
        vs.setOrthographic(o ?? !vs.orthographic)
      }),
    ]

    return () => {
      window.removeEventListener(THEME_EVENT, onTheme)
      unsubs.forEach((u) => u())
      engine.dispose()
      engineRef.current = null
    }
  }, [])

  useEffect(() => {
    engineRef.current?.setPaused(paused)
  }, [paused])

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
      <GenerationOverlay />
      <TextureSyncBanner />

      <div className="viewport-info">
        <span>{t('viewport.vertices', { count: stats.vertices })}</span>
        <span>{t('viewport.triangles', { count: stats.faces })}</span>
        {stats.points > 0 && <span>{t('viewport.points', { count: stats.points })}</span>}
        <span>{t(orthographic ? 'viewport.orthographic' : 'viewport.perspective')}</span>
        {sculpting && (
          <span className="viewport-edit-badge">
            {sculptStats && sculptStats.dabs > 0
              ? t('sculpt.badge', { fps: sculptStats.fps, ms: sculptStats.dabMs, kb: sculptStats.uploadKb })
              : t('sculpt.idle', { fps: sculptStats?.fps ?? '–', tris: sculptTris.toLocaleString() })}
          </span>
        )}
        {editActive && (
          <span className="viewport-edit-badge">
            {t('edit.badge', { mode: t(`edit.modes.${editMode}`), count: editCount })}
          </span>
        )}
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
        <IconButton icon={PenTool} label={t('edit.toggle')} shortcut="Tab" active={editActive} onClick={toggleEditMode} />
        {editActive &&
          (
            [
              ['vertex', CircleDot, '1'],
              ['edge', Minus, '2'],
              ['face', Square, '3'],
            ] as const
          ).map(([mode, icon, key]) => (
            <IconButton key={mode} icon={icon} label={t(`edit.modes.${mode}`)} shortcut={key} active={editMode === mode} onClick={() => setSelectMode(mode)} />
          ))}
        {hasSelection && (
          <>
            <span className="viewport-toolbar-divider" />
            <div className="viewport-transform" role="radiogroup" aria-label={t('sidebar.transform')}>
              {TRANSFORM_TOOLS.filter(([tool]) => tool !== 'select' || !ALWAYS_GIZMO.has(activeWorkspace)).map(([tool, icon, key]) => (
                <IconButton
                  key={tool}
                  icon={icon}
                  label={t(`tools.${tool}`)}
                  shortcut={activeWorkspace === 'modeling' ? key : undefined}
                  active={modelingTool === tool || (tool === 'move' && ALWAYS_GIZMO.has(activeWorkspace) && !TOOL_GIZMO[modelingTool])}
                  onClick={() => useToolStore.getState().setTool('modeling', tool)}
                />
              ))}
              <IconButton
                icon={Magnet}
                label={`${t('options.fields.snap')} · ${t(`options.choices.snap${snapTo.charAt(0).toUpperCase()}${snapTo.slice(1)}`)}`}
                active={snapOn}
                onClick={() => useOptionsStore.getState().setValue('modeling.snap', !snapOn)}
              />
              <IconButton icon={ArrowDownToLine} label={t('tools.dropToGround')} shortcut={shortcutFor('modeling.dropToGround')} onClick={() => executeCommand('modeling.dropToGround')} />
            </div>
          </>
        )}
        <span className="viewport-toolbar-divider" />
        <IconButton icon={Camera} label={t('viewport.screenshot')} onClick={screenshot} />
        <IconButton icon={Grid3x3} label={t('viewport.grid')} active={grid} onClick={toggleGrid} />
        <IconButton icon={ScanEye} label={t('viewport.xray')} shortcut={shortcutFor('view.toggleXray')} active={xray} onClick={toggleXray} />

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
        {sculpting ? t('sculpt.hint') : t('viewport.hint')}
      </p>
    </div>
  )
}
