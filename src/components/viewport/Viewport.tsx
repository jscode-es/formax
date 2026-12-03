'use client'

import { Camera, Circle, Globe, Grid3x3, Image, Lightbulb, Maximize, MousePointer2, Rainbow, type LucideIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Icon } from '@kivora/nextjs'
import { IconButton } from '@/components/ui/IconButton'
import { coreEvents } from '@/core/events/emitter'
import { SceneSync } from '@/engine/scene/scene-sync'
import { applyShading } from '@/engine/scene/shading'
import { frameObjects } from '@/engine/viewport/framing'
import { pickNode } from '@/engine/viewport/picking'
import { SelectionHelpers } from '@/engine/viewport/selection-helpers'
import { useDocumentStore } from '@/stores/document-store'
import { useSceneStore } from '@/stores/scene-store'
import { SHADING_MODES, useViewportStore, type ShadingMode } from '@/stores/viewport-store'

const SHADING_ICONS: Record<ShadingMode, LucideIcon> = {
  wireframe: Globe,
  solid: Circle,
  normals: Rainbow,
  texture: Image,
  lit: Lightbulb,
}

/** Pointer travel (px) that turns a click into an orbit drag. */
const CLICK_TOLERANCE = 4

interface ViewportApi {
  frame: () => void
  screenshot: () => void
}

/** Central 3D viewport: renders the document scene (src/engine) and handles selection. */
export function Viewport() {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<ViewportApi | null>(null)
  const stats = useSceneStore((s) => s.stats)
  const shading = useViewportStore((s) => s.shading)
  const grid = useViewportStore((s) => s.grid)
  const setShading = useViewportStore((s) => s.setShading)
  const toggleGrid = useViewportStore((s) => s.toggleGrid)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(window.devicePixelRatio)
    renderer.setClearColor(0x18191d)
    container.appendChild(renderer.domElement)
    const canvas = renderer.domElement

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 2000)
    camera.position.set(3.2, 2.4, 4)
    scene.add(camera)

    const controls = new OrbitControls(camera, canvas)
    controls.enableDamping = true
    controls.target.set(0, 0.5, 0)

    // Scene lights → "lit" mode.
    const sceneLights = new THREE.Group()
    sceneLights.add(new THREE.HemisphereLight(0xffffff, 0x2a2a35, 1.4))
    const sun = new THREE.DirectionalLight(0xffffff, 2.2)
    sun.position.set(4, 8, 5)
    sceneLights.add(sun)
    scene.add(sceneLights)

    // Studio light that follows the camera → "solid" mode.
    const studioLights = new THREE.Group()
    studioLights.add(new THREE.AmbientLight(0xffffff, 0.9))
    const head = new THREE.DirectionalLight(0xffffff, 1.8)
    head.position.set(1, 1, 2)
    studioLights.add(head)
    camera.add(studioLights)

    const gridHelper = new THREE.GridHelper(40, 40, 0x3a3d46, 0x24262b)
    gridHelper.userData.formaxHelper = true
    scene.add(gridHelper)

    // Document content.
    const content = new THREE.Group()
    scene.add(content)
    const sync = new SceneSync(content)
    const helpers = new SelectionHelpers(scene)

    const applyViewState = () => {
      const { shading: mode, grid: showGrid } = useViewportStore.getState()
      applyShading(content, mode)
      sceneLights.visible = mode === 'lit'
      studioLights.visible = mode === 'solid'
      gridHelper.visible = showGrid
    }

    const syncSelection = () => {
      const { selection } = useDocumentStore.getState()
      const objects = new Map<string, THREE.Object3D>()
      for (const id of selection.ids) {
        const o = sync.objectFor(id)
        if (o) objects.set(id, o)
      }
      helpers.update(objects, selection.activeId)
    }

    const syncDocument = () => {
      sync.update(useDocumentStore.getState().history.present.scene)
      applyViewState()
      syncSelection()
    }
    syncDocument()

    const unsubView = useViewportStore.subscribe(applyViewState)
    const unsubDoc = useDocumentStore.subscribe((s, prev) => {
      if (s.history.present.scene !== prev.history.present.scene) syncDocument()
      else if (s.selection !== prev.selection) syncSelection()
    })

    const frame = (ids?: readonly string[]) => {
      const sel = ids ?? useDocumentStore.getState().selection.ids
      const objs = sel.length ? sel.map((id) => sync.objectFor(id)).filter((o): o is THREE.Object3D => !!o) : [content]
      frameObjects(camera, controls, objs)
    }
    const unsubFrame = coreEvents.on('viewport:frame', ({ nodeIds }) => frame(nodeIds))

    apiRef.current = {
      frame: () => frame(),
      screenshot: () => {
        const a = document.createElement('a')
        a.href = canvas.toDataURL('image/png')
        a.download = 'formax-viewport.png'
        a.click()
      },
    }

    // Click to select (a drag orbits instead).
    let down: { x: number; y: number } | null = null
    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) down = { x: e.clientX, y: e.clientY }
    }
    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || !down) return
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_TOLERANCE
      down = null
      if (moved) return
      const id = pickNode(e, canvas, camera, content)
      useDocumentStore.getState().select(id, e.shiftKey ? 'toggle' : 'replace')
    }
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointerup', onPointerUp)

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = container
      if (w === 0 || h === 0) return
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(container)
    resize()

    renderer.setAnimationLoop(() => {
      controls.update()
      helpers.refresh()
      renderer.render(scene, camera)
    })

    return () => {
      apiRef.current = null
      unsubView()
      unsubDoc()
      unsubFrame()
      canvas.removeEventListener('pointerdown', onPointerDown)
      canvas.removeEventListener('pointerup', onPointerUp)
      renderer.setAnimationLoop(null)
      observer.disconnect()
      controls.dispose()
      applyShading(content, 'lit') // restore real materials before disposing
      helpers.dispose()
      sync.dispose()
      renderer.dispose()
      canvas.remove()
    }
  }, [])

  return (
    <div className="viewport">
      <div ref={containerRef} className="viewport-canvas" />

      <div className="viewport-info">
        <span>{t('viewport.vertices', { count: stats.vertices })}</span>
        <span>{t('viewport.triangles', { count: stats.faces })}</span>
      </div>

      <div className="viewport-toolbar" role="toolbar" aria-label={t('viewport.toolbar')}>
        <IconButton icon={Maximize} label={t('menu.frameSelection')} shortcut="F" onClick={() => apiRef.current?.frame()} />
        <IconButton icon={Camera} label={t('viewport.screenshot')} onClick={() => apiRef.current?.screenshot()} />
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
