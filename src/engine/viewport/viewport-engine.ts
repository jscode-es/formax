import { isGizmoPress, markGizmoPress } from './gizmo-press'
import { ObjectSnap, type SnapTarget } from './object-snap'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { ViewHelper } from 'three/addons/helpers/ViewHelper.js'
import type { Scene, Transform } from '@/core/project/types'
import { selectionCenter, selectionVertices, type Vec3 } from '@/geometry/edit/edit-mesh'
import { anyPointInRect, elementsInRect, pointInRect, rectFromClient, type NdcRect } from '@/geometry/select/box-select'
import type { Brush, BrushParams } from '@/geometry/sculpt/brush'
import type { SculptSession } from '@/geometry/sculpt/session'
import { NODE_ID, SceneSync } from '../scene/scene-sync'
import { applyShading, type ShadingMode } from '../scene/shading'
import { renderReviewSheets, type ReviewOptions } from './review-render'
import { EditOverlay, elementFromHit, type EditView } from './edit-overlay'
import { frameObjects } from './framing'
import { GenerationPreview } from './generation-preview'
import { pickNode } from './picking'
import { SculptLayer, type SculptHit } from './sculpt-layer'
import { SelectionHelpers } from './selection-helpers'
import { SelectionOutline } from './selection-outline'
import { PaintController, type PaintBinding } from './paint-controller'
import { WeightPaintController, type WeightBinding } from './weight-paint-controller'
import { SeamController, type SeamBinding } from './seam-controller'
import { RetopoController, type RetopoBinding } from './retopo-controller'
import { HeatmapOverlay, type Heatmap } from './heatmap-overlay'
import { ProblemsOverlay, type ProblemOverlayData } from './problems-overlay'
import type { DirtyRect } from '@/geometry/paint/paint-session'
import { canvasPalette } from '../theme/palette'
import { finalRender, studioEnvironment } from './final-render'
import { decodeEnvironment, prefilterEnvironment } from './environment-map'
import type { RenderRequest } from '@/core/render/render-types'

export type GizmoMode = 'translate' | 'rotate' | 'scale' | null
export type ViewPreset = 'front' | 'back' | 'right' | 'left' | 'top' | 'bottom'

/** Pointer travel (px) that turns a click into an orbit drag. */
const CLICK_TOLERANCE = 4

const VIEW_DIRECTIONS: Record<ViewPreset, THREE.Vector3> = {
  front: new THREE.Vector3(0, 0, 1),
  back: new THREE.Vector3(0, 0, -1),
  right: new THREE.Vector3(1, 0, 0),
  left: new THREE.Vector3(-1, 0, 0),
  top: new THREE.Vector3(0, 1, 0.0001),
  bottom: new THREE.Vector3(0, -1, 0.0001),
}

export interface ViewportCallbacks {
  /** Click selection (null = empty space). */
  onPick: (id: string | null, additive: boolean) => void
  /** Live gizmo edits. `dragId` is stable for the whole drag (use it as merge key). */
  /** The document's environment map could not be decoded. */
  onEnvironmentError?: (name: string) => void
  onTransform: (id: string, transform: Transform, dragId: string) => void
  /** Live gizmo edits on a multiple selection (each node's new local transform). */
  onTransformMany?: (items: { id: string; transform: Transform }[], dragId: string) => void
  /** Ctrl+drag rectangle: nodes inside (`additive` = Shift held, add to the selection). */
  onBoxSelect?: (ids: string[], additive: boolean) => void
  /** Edit mode Ctrl+drag rectangle: elements inside. */
  onEditBoxSelect?: (ids: (number | string)[], additive: boolean) => void
  /** Edit mode knife: the drawn line (NDC points) and the object's model-view-projection matrix. */
  onKnife?: (path: [number, number][], mvp: number[], view: { eye?: [number, number, number]; dir?: [number, number, number] }) => void
  /** Edit mode knife started (true) or ended (false). */
  onKnifeState?: (active: boolean) => void
  /** Edit mode: element picked (vertex index, edge key or face index; null = empty space). */
  onEditPick: (id: number | string | null, additive: boolean) => void
  /** Edit mode: gizmo moved the element selection by `delta` (object local space) since drag start. */
  onEditTranslate: (delta: Vec3, dragId: string) => void
  /** Sculpt mode: a stroke finished (the session changed). */
  onSculptStroke?: () => void
  /** Sculpt mode: performance figures, about twice a second. */
  onSculptStats?: (stats: SculptStats) => void
}

/** Brush to use for the next dabs; `radiusPx` is converted to world units at the hit point. */
export interface SculptBrushState {
  brush: Brush
  params: Omit<BrushParams, 'radius' | 'viewDir'>
  radiusPx: number
  frontFacesOnly: boolean
}

export interface SculptBinding {
  nodeId: string
  session: SculptSession
  /** Resolved per dab so modifier keys (Shift = smooth, Ctrl = invert) apply live. */
  brush: (mods: { shift: boolean; ctrl: boolean }) => SculptBrushState | null
}

export interface SculptStats {
  fps: number
  /** Average CPU time per dab (ms) in the last interval. */
  dabMs: number
  dabs: number
  /** Average GPU upload per frame while sculpting (KB). */
  uploadKb: number
}

/** Edit mode state pushed by the app. */
export interface EditState extends EditView {
  nodeId: string
  faceOfTriangle: Uint32Array
}

/**
 * Framework-agnostic 3D viewport: renderer, cameras, orbit, gizmo, selection,
 * shading and document sync. The React component only wires it to app state.
 */
export class ViewportEngine {
  readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly perspective = new THREE.PerspectiveCamera(45, 1, 0.05, 2000)
  private readonly ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -1000, 1000)
  private camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = this.perspective
  private readonly controls: OrbitControls
  private readonly gizmo: TransformControls
  private readonly content = new THREE.Group()
  private readonly sync = new SceneSync(this.content)
  private readonly helpers = new SelectionHelpers(this.scene)
  private readonly outline = new SelectionOutline()
  private readonly paint: PaintController
  private readonly weights: WeightPaintController
  private readonly seams: SeamController
  private readonly retopo: RetopoController
  private readonly heatmap: HeatmapOverlay
  private readonly problems: ProblemsOverlay
  /** Axes in the corner: shows the view orientation, click an axis to look along it. */
  private readonly viewHelper: ViewHelper
  private viewHelperDown = false
  private selectionIds: readonly string[] = []
  /** Animated transforms at the current frame, shown over the document's (B12). */
  private pose: Map<string, Partial<Record<'position' | 'rotation' | 'scale', [number, number, number]>>> = new Map()
  /** Gizmo target for a multiple selection: at the selection's center, turned like the active object. */
  private readonly pivot = new THREE.Object3D()
  /** World matrices at drag start (multiple selection). */
  private multiDrag: { pivot0: THREE.Matrix4; start: Map<string, THREE.Matrix4> } | null = null
  /** Rectangle selection in progress (client coordinates). */
  private box: { x0: number; y0: number; x1: number; y1: number; el: HTMLDivElement } | null = null
  private readonly sceneLights = new THREE.Group()
  private readonly studioLights = new THREE.Group()
  /** Fill light for "lit"; the studio environment already lights from every side, so it steps aside then. */
  private readonly sky = new THREE.HemisphereLight(0xffffff, 0x2a2a35, 1.4)
  private grid = new THREE.GridHelper(40, 40, 0x3a3d46, 0x24262b)
  private readonly observer: ResizeObserver
  private shading: ShadingMode = 'lit'
  private xray = false
  /** Covered by another editor: skip rendering (B15). */
  private paused = false
  /** Studio environment light in "lit" (B13.1), built on first use. */
  private env: THREE.Texture | null = null
  private envOn = true
  private envIntensity = 1
  /** Minimum ms between frames (0 = every display refresh). */
  private frameInterval = 0
  private lastFrame = 0
  /** Rotation of the environment around Y (radians). */
  private envRotation = 0
  /** The document's environment map (B13.1): its texture id, decoded map and viewport lighting. */
  private customEnv: { id: string; map: THREE.Texture | null; lit: THREE.Texture | null } | null = null
  /** The document has its own lights: the default ones step aside. */
  private docHasLights = false
  private gizmoMode: GizmoMode = null
  private snapTarget: SnapTarget = 'increment'
  private readonly objectSnap = new ObjectSnap()
  /** Last pointer position over the canvas (NDC), for object snapping while the gizmo drags. */
  private pointerNdc = new THREE.Vector2()
  private snapping = false
  private activeId: string | null = null
  private dragId: string | null = null
  private pointerDown: { x: number; y: number } | null = null
  private justDragged = false
  private readonly editOverlay = new EditOverlay()
  private readonly editProxy = new THREE.Object3D()
  private edit: EditState | null = null
  private editDragStart: THREE.Vector3 | null = null
  private readonly preview: GenerationPreview
  private readonly timer = new THREE.Timer()
  private sculpt: { binding: SculptBinding; layer: SculptLayer; hidden: THREE.Object3D | null } | null = null
  private stroke: { last: THREE.Vector3; radius: number; grab?: { plane: THREE.Plane; start: THREE.Vector3 } } | null = null
  private strokeHappened = false
  private readonly perf = { frames: 0, dabs: 0, dabMs: 0, upload: 0, since: performance.now() }

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: ViewportCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(window.devicePixelRatio)
    this.renderer.setClearColor(0x18191d)
    // Lit surfaces can add up to more than full white (key light + sky + studio environment):
    // Khronos PBR Neutral keeps colours as authored up to ~0.76 and only rolls off highlights,
    // so a white untextured model keeps its shading instead of clipping to a flat silhouette.
    // Helpers and diagnostic views opt out with `toneMapped: false`.
    this.renderer.toneMapping = THREE.NeutralToneMapping
    container.appendChild(this.renderer.domElement)
    const canvas = this.renderer.domElement

    this.perspective.position.set(3.2, 2.4, 4)
    this.scene.add(this.perspective, this.ortho)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.target.set(0, 0.5, 0)

    this.viewHelper = new ViewHelper(this.camera, canvas)
    // Same vector as the orbit target, so the helper turns the camera around it.
    this.viewHelper.center = this.controls.target
    // Top-right, like other 3D tools (the bottom is taken by the toolbar); `top` wins over `bottom`.
    this.viewHelper.location.top = 8
    this.viewHelper.location.right = 8

    // Lights: scene lights for "lit", a camera-following studio light for "solid".
    this.sceneLights.add(this.sky)
    const sun = new THREE.DirectionalLight(0xffffff, 2.2)
    sun.position.set(4, 8, 5)
    this.sceneLights.add(sun)
    this.scene.add(this.sceneLights)
    this.studioLights.add(new THREE.AmbientLight(0xffffff, 0.9))
    const head = new THREE.DirectionalLight(0xffffff, 1.8)
    head.position.set(1, 1, 2)
    this.studioLights.add(head)
    this.perspective.add(this.studioLights)

    this.grid.userData.formaxHelper = true
    for (const m of [this.grid.material].flat()) m.toneMapped = false
    this.scene.add(this.grid, this.content)
    this.preview = new GenerationPreview(this.scene)

    // Transform gizmo.
    this.gizmo = new TransformControls(this.camera, canvas)
    this.gizmo.size = 0.9
    const gizmoHelper = this.gizmo.getHelper()
    gizmoHelper.userData.formaxHelper = true
    this.scene.add(gizmoHelper)
    this.gizmo.addEventListener('dragging-changed', (e) => {
      const dragging = Boolean((e as { value?: unknown }).value)
      this.controls.enabled = !dragging
      if (dragging) {
        this.dragId = `${this.activeId}:${performance.now()}`
        this.editDragStart = this.edit ? this.editProxy.position.clone() : null
        if (this.gizmo.object === this.pivot) this.beginMultiDrag()
        this.beginObjectSnap()
      } else {
        this.objectSnap.end()
        this.snapping = false
        this.dragId = null
        this.editDragStart = null
        this.multiDrag = null
        this.justDragged = true
        this.placeEditProxy()
        this.reattachGizmo()
      }
    })
    this.gizmo.addEventListener('objectChange', () => {
      if (this.edit && this.gizmo.object === this.editProxy && this.editDragStart && this.dragId) {
        const d = this.editProxy.position.clone().sub(this.editDragStart)
        this.callbacks.onEditTranslate([d.x, d.y, d.z], this.dragId)
        return
      }
      if (this.gizmo.object === this.pivot) {
        this.applyMultiDrag()
        return
      }
      const obj = this.gizmo.object
      const id = obj?.userData[NODE_ID] as string | undefined
      if (!obj || !id || !this.dragId) return
      if (this.snapping && this.snapTarget !== 'increment') this.applyObjectSnap(obj, this.snapTarget)
      this.callbacks.onTransform(
        id,
        {
          position: obj.position.toArray() as Transform['position'],
          rotation: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
          scale: obj.scale.toArray() as Transform['scale'],
        },
        this.dragId,
      )
    })

    // Capture phase, first: a press on the axes helper must not orbit, sculpt or pick.
    canvas.addEventListener('pointerdown', this.onViewHelperDown, { capture: true })
    // Knife: clicks place cut points instead of picking or orbiting.
    canvas.addEventListener('pointerdown', this.onKnifeDown, { capture: true })
    canvas.addEventListener('pointerup', this.onKnifeUp, { capture: true })
    // Before brushes and retopology tools: a press on a gizmo handle belongs to the gizmo.
    canvas.addEventListener('pointerdown', this.onGizmoMark, { capture: true })
    canvas.addEventListener('pointermove', this.onTrackPointer, { capture: true })
    canvas.addEventListener('pointerdown', this.onBoxDown, { capture: true })
    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointerup', this.onPointerUp)
    // Capture phase: runs before OrbitControls' own pointerdown, so a stroke can stop the orbit.
    canvas.addEventListener('pointerdown', this.onSculptDown, { capture: true })
    canvas.addEventListener('pointermove', this.onSculptMove)
    canvas.addEventListener('pointerup', this.onSculptUp)
    canvas.addEventListener('pointerleave', this.onSculptLeave)
    // Texture painting (B8.2): its own pointer handling and live texture.
    this.paint = new PaintController({
      canvas,
      renderer: this.renderer,
      scene: this.scene,
      camera: () => this.camera,
      controls: this.controls,
      objectFor: (id) => this.sync.objectFor(id),
      worldPerPixel: (p) => this.worldPerPixel(p),
      reshade: () => {
        applyShading(this.content, this.shading, this.xray)
        this.weights?.install()
      },
    })
    // Weight painting (B11.3): heat map on the skinned mesh and its own brush.
    this.weights = new WeightPaintController({
      canvas,
      scene: this.scene,
      camera: () => this.camera,
      controls: this.controls,
      objectFor: (id) => this.sync.objectFor(id),
      worldPerPixel: (p) => this.worldPerPixel(p),
    })
    // UV seams (B7.1): red overlay and edge clicks with the marking tool.
    this.seams = new SeamController({ canvas, camera: () => this.camera, objectFor: (id) => this.sync.objectFor(id) })
    // Manual retopology (B10.3).
    this.heatmap = new HeatmapOverlay((id) => this.sync.objectFor(id))
    this.problems = new ProblemsOverlay((id) => this.sync.objectFor(id))
    this.retopo = new RetopoController({ canvas, camera: () => this.camera, objectFor: (id) => this.sync.objectFor(id), worldPerPixel: (p) => this.worldPerPixel(p) })

    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(container)
    this.resize()

    this.renderer.setAnimationLoop((time) => {
      if (this.paused) return
      // Frame cap (e.g. while a local AI model needs the GPU): skip frames below the interval.
      if (this.frameInterval > 0) {
        if (time - this.lastFrame < this.frameInterval) return
        this.lastFrame = time
      }
      this.timer.update()
      const dt = Math.min(0.1, this.timer.getDelta())
      if (this.viewHelper.animating) this.viewHelper.update(dt)
      else this.controls.update()
      this.adaptGrid()
      this.helpers.refresh()
      this.preview.update(dt)
      this.paint.flush()
      if (this.sculpt) {
        this.sculpt.layer.flush()
        this.trackPerf(this.sculpt.layer.lastUploadBytes)
      }
      this.renderer.render(this.scene, this.camera)
      this.renderOverlays()
    })
  }

  // ── Document ────────────────────────────────────────────────────────────
  setDocument(scene: Scene): void {
    this.sync.update(scene)
    this.syncEnvironmentMap(scene)
    const hadLights = this.docHasLights
    this.docHasLights = Object.values(scene.nodes).some((n) => n.kind === 'light' && n.visible)
    if (hadLights !== this.docHasLights) this.updateLighting()
    applyShading(this.content, this.shading, this.xray)
    this.applyPose()
    this.paint.install()
    this.weights.install()
    this.weights.invalidate()
    this.seams.install()
    this.retopo.install()
    this.heatmap.install()
    this.problems.install()
    this.reattachGizmo()
    if (this.sculpt) this.placeSculpt()
  }

  // ── Sculpt mode (B9) ────────────────────────────────────────────────────
  /** Enters sculpt mode on a session (null leaves it). The document object is hidden meanwhile. */
  setSculpt(binding: SculptBinding | null): void {
    if (this.sculpt?.binding === binding) return
    if (this.sculpt) {
      if (this.sculpt.hidden) this.sculpt.hidden.visible = true
      this.sculpt.layer.dispose()
      this.sculpt = null
      this.stroke = null
      this.controls.enabled = true
    }
    if (!binding) return
    const layer = new SculptLayer(this.scene, binding.session)
    this.sculpt = { binding, layer, hidden: null }
    this.placeSculpt()
    this.perf.since = performance.now()
  }

  /** Animation pose at the current frame (nodes not in the map show their document transform). */
  setPose(pose: Map<string, Partial<Record<'position' | 'rotation' | 'scale', [number, number, number]>>>): void {
    for (const id of this.pose.keys()) if (!pose.has(id)) this.sync.resetTransform(id)
    this.pose = pose
    this.applyPose()
    this.weights.invalidate()
  }

  private applyPose(): void {
    // Never fight the gizmo while it drags the object.
    const dragged = this.dragId ? this.gizmo.object : null
    for (const [id, p] of this.pose) {
      const o = this.sync.objectFor(id)
      if (!o || o === dragged) continue
      if (p.position) o.position.fromArray(p.position)
      if (p.rotation) o.rotation.set(p.rotation[0], p.rotation[1], p.rotation[2])
      if (p.scale) o.scale.fromArray(p.scale)
    }
    if (!this.multiDrag && this.gizmo.object === this.pivot) this.placePivot(this.gizmoTargets())
  }

  /** Texture painting session (null = not painting). */
  setPaint(binding: PaintBinding | null): void {
    this.paint.set(binding)
  }

  /** Puts a node's object back on its document (or animation) transform, e.g. after IK used a drag. */
  resetObject(id: string): void {
    this.sync.resetTransform(id)
    const p = this.pose.get(id)
    const o = this.sync.objectFor(id)
    if (p && o) {
      if (p.position) o.position.fromArray(p.position)
      if (p.rotation) o.rotation.set(p.rotation[0], p.rotation[1], p.rotation[2])
      if (p.scale) o.scale.fromArray(p.scale)
    }
    this.weights.invalidate()
  }

  /** Colour overlay of per-vertex values (null = none). */
  setHeatmap(heat: Heatmap | null): void {
    this.heatmap.set(heat)
  }

  /** Mesh problem markers over a node (Print 3D, null = none). */
  setProblems(data: ProblemOverlayData | null): void {
    this.problems.set(data)
  }

  /** Manual retopology session (null = off). */
  setRetopo(binding: RetopoBinding | null): void {
    this.retopo.set(binding)
  }

  /** UV seams of the active mesh (null = not shown). */
  setSeams(binding: SeamBinding | null): void {
    this.seams.set(binding)
  }

  /** Weight painting session (null = not painting). */
  setWeightPaint(binding: WeightBinding | null): void {
    this.weights.set(binding)
    if (!binding) applyShading(this.content, this.shading, this.xray) // real materials back
  }

  /** Weights changed outside a stroke (undo/redo) or another bone is painted. */
  weightRefresh(vertices: number[] | null): void {
    this.weights.refresh(vertices)
  }

  /** The paint session changed outside a stroke (undo/redo). */
  paintRefresh(rect: DirtyRect | null): void {
    this.paint.refresh(rect)
  }

  /** The session changed outside a stroke (undo/redo): upload everything. */
  sculptRefresh(verts?: ArrayLike<number> | null): void {
    if (!this.sculpt) return
    if (verts) this.sculpt.layer.markDirty(verts)
    else this.sculpt.layer.markAllDirty()
    this.sculpt.layer.endStroke()
  }

  private placeSculpt(): void {
    const sc = this.sculpt
    if (!sc) return
    const target = this.sync.objectFor(sc.binding.nodeId)
    if (sc.hidden && sc.hidden !== target) sc.hidden.visible = true
    if (target) {
      target.visible = false
      sc.hidden = target
      sc.layer.follow(target)
    }
  }

  private ndc(e: PointerEvent): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect()
    return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
  }

  /** World units covered by one screen pixel at `point`. */
  private worldPerPixel(point: THREE.Vector3): number {
    const h = Math.max(1, this.container.clientHeight)
    if (this.camera instanceof THREE.OrthographicCamera) return (this.camera.top - this.camera.bottom) / this.camera.zoom / h
    const dist = this.camera.position.distanceTo(point)
    return (2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))) / h
  }

  private sculptScale(): number {
    const e = this.sculpt!.layer.mesh.matrixWorld.elements
    return Math.max(Math.hypot(e[0]!, e[1]!, e[2]!), Math.hypot(e[4]!, e[5]!, e[6]!), Math.hypot(e[8]!, e[9]!, e[10]!)) || 1
  }

  /** Brush state for this event + radius in mesh units; null = no brush. */
  private brushAt(e: PointerEvent, hit: SculptHit): { state: SculptBrushState; radius: number } | null {
    const state = this.sculpt?.binding.brush({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey })
    if (!state) return null
    return { state, radius: (state.radiusPx * this.worldPerPixel(hit.worldPoint)) / this.sculptScale() }
  }

  private worldNormal(hit: SculptHit): THREE.Vector3 {
    return hit.normal.clone().transformDirection(this.sculpt!.layer.mesh.matrixWorld)
  }

  private dab(e: PointerEvent, point: THREE.Vector3, normal: THREE.Vector3, brush: { state: SculptBrushState; radius: number }): void {
    const sc = this.sculpt!
    const camLocal = this.camera.position.clone().applyMatrix4(sc.layer.mesh.matrixWorld.clone().invert())
    const view = point.clone().sub(camLocal).normalize()
    const pressure = e.pointerType === 'pen' ? Math.max(0.05, e.pressure) : 1
    const t0 = performance.now()
    const result = sc.binding.session.applyDab(
      brush.state.brush,
      { center: [point.x, point.y, point.z], normal: [normal.x, normal.y, normal.z], pressure },
      { ...brush.state.params, radius: brush.radius, viewDir: brush.state.frontFacesOnly ? [view.x, view.y, view.z] : undefined },
    )
    this.perf.dabMs += performance.now() - t0
    this.perf.dabs++
    sc.layer.markDirty(result.verts)
    sc.layer.markDirty(result.normals)
  }

  private onSculptDown = (e: PointerEvent) => {
    const sc = this.sculpt
    // Alt + drag orbits even over the mesh; other buttons keep their camera roles.
    if (!sc || e.button !== 0 || e.altKey || isGizmoPress(e)) return
    const hit = sc.layer.raycast(this.ndc(e), this.camera)
    if (!hit) return
    const brush = this.brushAt(e, hit)
    if (!brush) return
    this.controls.enabled = false
    this.renderer.domElement.setPointerCapture(e.pointerId)
    sc.binding.session.beginStroke(hit.tri)
    this.stroke = { last: hit.point.clone(), radius: brush.radius }
    this.strokeHappened = true
    if (brush.state.brush.target === 'grab') {
      // Grab drags on a plane through the hit, facing the camera.
      const facing = this.camera.getWorldDirection(new THREE.Vector3())
      this.stroke.grab = { plane: new THREE.Plane().setFromNormalAndCoplanarPoint(facing, hit.worldPoint), start: hit.worldPoint.clone() }
      const pressure = e.pointerType === 'pen' ? Math.max(0.05, e.pressure) : 1
      sc.binding.session.beginGrab(
        { center: [hit.point.x, hit.point.y, hit.point.z], normal: [hit.normal.x, hit.normal.y, hit.normal.z], pressure },
        { ...brush.state.params, radius: brush.radius },
      )
      return
    }
    this.dab(e, hit.point, hit.normal, brush)
  }

  /** Grab: pointer → plane → mesh-space offset from the start point. */
  private dragGrab(e: PointerEvent): void {
    const sc = this.sculpt!
    const grab = this.stroke!.grab!
    this.raycaster.setFromCamera(this.ndc(e), this.camera)
    const world = this.raycaster.ray.intersectPlane(grab.plane, new THREE.Vector3())
    if (!world) return
    const inv = sc.layer.mesh.matrixWorld.clone().invert()
    const d = world.applyMatrix4(inv).sub(grab.start.clone().applyMatrix4(inv))
    const t0 = performance.now()
    const result = sc.binding.session.updateGrab([d.x, d.y, d.z])
    this.perf.dabMs += performance.now() - t0
    this.perf.dabs++
    sc.layer.markDirty(result.verts)
    sc.layer.markDirty(result.normals)
  }

  private onSculptMove = (e: PointerEvent) => {
    const sc = this.sculpt
    if (!sc) return
    if (this.stroke?.grab) {
      sc.layer.setCursor(null, 0)
      this.dragGrab(e)
      return
    }
    const hit = sc.layer.raycast(this.ndc(e), this.camera)
    const brush = hit ? this.brushAt(e, hit) : null
    sc.layer.setCursor(hit, brush ? brush.radius * this.sculptScale() : 0, hit ? this.worldNormal(hit) : undefined)
    if (!this.stroke || !hit || !brush) return
    // Dabs every 15 % of the radius along the path, so fast strokes stay continuous.
    const spacing = Math.max(brush.radius * 0.15, 1e-6)
    const dist = this.stroke.last.distanceTo(hit.point)
    const steps = Math.min(30, Math.floor(dist / spacing))
    for (let k = 1; k <= steps; k++) {
      const p = this.stroke.last.clone().lerp(hit.point, (k * spacing) / dist)
      this.dab(e, p, hit.normal, brush)
    }
    if (steps > 0) this.stroke.last.lerp(hit.point, Math.min(1, (steps * spacing) / dist))
  }

  private onSculptUp = (e: PointerEvent) => {
    if (!this.sculpt || !this.stroke) return
    this.stroke = null
    this.controls.enabled = true
    if (this.renderer.domElement.hasPointerCapture(e.pointerId)) this.renderer.domElement.releasePointerCapture(e.pointerId)
    this.sculpt.binding.session.endStroke()
    this.sculpt.layer.endStroke()
    this.callbacks.onSculptStroke?.()
  }

  private onSculptLeave = () => {
    if (this.sculpt && !this.stroke) this.sculpt.layer.setCursor(null, 0)
  }

  private trackPerf(uploadBytes: number): void {
    const p = this.perf
    p.frames++
    p.upload += uploadBytes
    const now = performance.now()
    if (now - p.since < 500) return
    const secs = (now - p.since) / 1000
    this.callbacks.onSculptStats?.({
      fps: Math.round(p.frames / secs),
      dabMs: p.dabs ? +(p.dabMs / p.dabs).toFixed(2) : 0,
      dabs: p.dabs,
      uploadKb: Math.round(p.upload / p.frames / 1024),
    })
    p.frames = p.dabs = p.dabMs = p.upload = 0
    p.since = now
  }

  /** Enters/updates/leaves mesh edit mode (null = object mode). */
  setEdit(state: EditState | null): void {
    if (!state) this.endKnife(false)
    this.edit = state
    this.sync.setModifierBypass(state?.nodeId ?? null)
    const target = state ? this.sync.objectFor(state.nodeId) ?? null : null
    this.editOverlay.update(target, state)
    if (!this.editDragStart) this.placeEditProxy()
    this.reattachGizmo()
  }

  private placeEditProxy(): void {
    const target = this.edit ? this.sync.objectFor(this.edit.nodeId) : undefined
    if (!this.edit || !target) {
      this.editProxy.removeFromParent()
      return
    }
    if (this.editProxy.parent !== target) target.add(this.editProxy)
    const verts = selectionVertices(this.edit.mesh, this.edit.mode, this.edit.selection)
    this.editProxy.position.set(...selectionCenter(this.edit.mesh, verts))
    this.editProxy.rotation.set(0, 0, 0)
    this.editProxy.scale.set(1, 1, 1)
  }

  setSelection(ids: readonly string[], activeId: string | null): void {
    const objects = new Map<string, THREE.Object3D>()
    for (const id of ids) {
      const o = this.sync.objectFor(id)
      if (o) objects.set(id, o)
    }
    // Meshes get the real outline; lights, cameras, point clouds… keep a box.
    this.helpers.update(this.outline.setSelection(objects, activeId), activeId)
    this.activeId = activeId
    this.selectionIds = ids
    this.reattachGizmo()
  }

  /** Selection color (the app accent); the active object gets a lighter shade. */
  setSelectionColor(hex: string): void {
    const base = new THREE.Color(hex)
    const active = base.clone().lerp(new THREE.Color(0xffffff), 0.55)
    this.outline.setColors(base.getHex(), active.getHex())
    this.helpers.setColors(base.getHex(), active.getHex())
    this.seams.setAccent(hex)
  }

  // ── View state ──────────────────────────────────────────────────────────
  setShading(mode: ShadingMode): void {
    this.shading = mode
    applyShading(this.content, mode, this.xray)
    this.weights.install()
    this.updateLighting()
  }

  /** Studio environment lighting for the "lit" mode and final renders. */
  setEnvironment(on: boolean, intensity: number, rotationDeg = this.envRotation * (180 / Math.PI)): void {
    this.envOn = on
    this.envIntensity = intensity
    this.envRotation = (rotationDeg * Math.PI) / 180
    this.updateLighting()
  }

  /** Decodes the document's environment map when it changes (the studio is used meanwhile). */
  private syncEnvironmentMap(scene: Scene): void {
    const id = scene.environmentMap && scene.textures[scene.environmentMap] ? scene.environmentMap : null
    if ((this.customEnv?.id ?? null) === id) return
    this.customEnv?.map?.dispose()
    this.customEnv?.lit?.dispose()
    this.customEnv = id ? { id, map: null, lit: null } : null
    this.updateLighting()
    if (!id) return
    const asset = scene.textures[id]!
    decodeEnvironment(asset).then(
      (map) => {
        if (this.customEnv?.id !== id) return void map.dispose()
        this.customEnv.map = map
        this.customEnv.lit = prefilterEnvironment(this.renderer, map)
        this.updateLighting()
      },
      (err: unknown) => {
        console.error(err)
        this.callbacks.onEnvironmentError?.(asset.name)
      },
    )
  }

  private updateLighting(): void {
    const lit = this.shading === 'lit'
    this.sceneLights.visible = lit && !this.docHasLights
    this.studioLights.visible = this.shading === 'solid'
    this.sky.visible = !this.envOn
    const custom = this.customEnv?.lit ?? null
    if (lit && this.envOn && !custom && !this.env) this.env = studioEnvironment(this.renderer)
    this.scene.environment = lit && this.envOn ? (custom ?? this.env) : null
    this.scene.environmentIntensity = this.envIntensity
    this.scene.environmentRotation.set(0, this.envRotation, 0)
  }

  /** Where the viewport camera is (to create a camera node there). */
  viewTransform(): { position: [number, number, number]; rotation: [number, number, number]; target: [number, number, number]; fov: number } {
    const c = this.camera
    return {
      position: c.position.toArray() as [number, number, number],
      rotation: [c.rotation.x, c.rotation.y, c.rotation.z],
      target: this.controls.target.toArray() as [number, number, number],
      fov: this.perspective.fov,
    }
  }

  /** Final render with its own renderer (B13.2). */
  render(req: RenderRequest, onProgress?: (f: number) => void, signal?: AbortSignal): Promise<Blob | null> {
    const node = req.cameraId ? this.sync.objectFor(req.cameraId) : undefined
    const camera = node instanceof THREE.PerspectiveCamera ? node : this.camera
    return finalRender(
      {
        scene: this.scene,
        content: this.content,
        camera,
        target: this.controls.target.clone(),
        defaultLights: this.docHasLights ? null : this.sceneLights,
        environmentMap: this.customEnv?.map ?? null,
        environmentRotation: this.envRotation,
        litShading: (on) => {
          applyShading(this.content, on ? 'lit' : this.shading, on ? false : this.xray)
          this.paint.install()
          if (!on) this.weights.install()
        },
      },
      req,
      onProgress,
      signal,
    )
  }

  /** Contact sheets of some nodes from several views (B6.9 art director), off screen. */
  renderReviewViews(nodeIds: readonly string[], opts: ReviewOptions): Promise<Blob[]> {
    const targets = nodeIds.map((id) => this.sync.objectFor(id)).filter((o): o is THREE.Object3D => !!o)
    return renderReviewSheets(
      {
        scene: this.scene,
        content: this.content,
        targets,
        defaultLights: this.docHasLights ? null : this.sceneLights,
        litShading: (on) => {
          applyShading(this.content, on ? 'lit' : this.shading, on ? false : this.xray)
          this.paint.install()
          if (!on) this.weights.install()
        },
      },
      opts,
    )
  }

  /** Draws at most `fps` frames per second (null = as often as the display refreshes). */
  setFrameCap(fps: number | null): void {
    this.frameInterval = fps && fps > 0 ? 1000 / fps : 0
  }

  setPaused(paused: boolean): void {
    this.paused = paused
  }

  /** See-through surfaces (Alt+Z). */
  setXray(on: boolean): void {
    if (on === this.xray) return
    this.xray = on
    applyShading(this.content, this.shading, on)
    this.weights.install()
  }

  setGrid(visible: boolean): void {
    this.grid.visible = visible
  }

  /**
   * Grid cells grow in powers of ten with the view distance (1 m, 10 m, 100 m… or 10 cm up
   * close), so the grid stays readable whatever the model's size.
   */
  private adaptGrid(): void {
    const dist = this.camera instanceof THREE.OrthographicCamera
      ? (this.ortho.top - this.ortho.bottom) / this.ortho.zoom
      : this.camera.position.distanceTo(this.controls.target)
    const step = Math.pow(10, Math.round(Math.log10(Math.max(1e-3, dist) / 8)))
    const scale = Math.min(1e4, Math.max(0.01, step))
    if (this.grid.scale.x !== scale) this.grid.scale.setScalar(scale)
  }

  /** Background and grid for the current light/dark theme (engine/theme/palette). */
  applyTheme(): void {
    const p = canvasPalette()
    this.renderer.setClearColor(p.viewportBg)
    const visible = this.grid.visible
    this.grid.removeFromParent()
    this.grid.dispose()
    this.grid = new THREE.GridHelper(40, 40, p.gridMajor, p.gridMinor)
    this.grid.userData.formaxHelper = true
    for (const m of [this.grid.material].flat()) m.toneMapped = false
    this.grid.visible = visible
    this.scene.add(this.grid)
  }

  /**
   * `snap`: increment for the gizmo (null = off). `snapTo`: with snapping on, what a moved object
   * sticks to: grid increments, or the vertices, edges or faces of other objects.
   */
  setGizmo(mode: GizmoMode, space: 'world' | 'local' = 'world', snap: number | null = null, snapTo: SnapTarget = 'increment'): void {
    this.gizmoMode = mode
    this.snapTarget = snap === null ? 'increment' : snapTo
    this.gizmo.setSpace(space)
    this.gizmo.setTranslationSnap(snapTo === 'increment' ? snap : null)
    this.gizmo.setScaleSnap(snap)
    this.gizmo.setRotationSnap(snap ? THREE.MathUtils.degToRad(15) : null)
    this.reattachGizmo()
  }

  /** Frames the given nodes, or the whole scene when empty. */
  frame(ids: readonly string[]): void {
    const objs = ids.length ? ids.map((id) => this.sync.objectFor(id)).filter((o): o is THREE.Object3D => !!o) : [this.content]
    if (this.isOrthographic) this.alignPerspectiveToOrtho()
    frameObjects(this.perspective, this.controls, objs)
    if (this.isOrthographic) this.syncOrthoFromPerspective()
  }

  viewFrom(preset: ViewPreset): void {
    const cam = this.camera
    const distance = cam.position.distanceTo(this.controls.target) || 5
    cam.position.copy(this.controls.target).addScaledVector(VIEW_DIRECTIONS[preset], distance)
    cam.lookAt(this.controls.target)
    this.controls.update()
  }

  /** Puts the (inactive) perspective camera on the ortho camera's view direction. */
  private alignPerspectiveToOrtho(): void {
    const dir = this.ortho.position.clone().sub(this.controls.target).normalize()
    const distance = this.perspective.position.distanceTo(this.controls.target) || 5
    this.perspective.position.copy(this.controls.target).addScaledVector(dir, distance)
    this.perspective.lookAt(this.controls.target)
  }

  get isOrthographic(): boolean {
    return this.camera === this.ortho
  }

  setOrthographic(ortho: boolean): void {
    if (ortho === this.isOrthographic) return
    if (ortho) {
      this.syncOrthoFromPerspective()
      this.camera = this.ortho
    } else {
      // Keep the visible size when going back to perspective.
      const dir = this.ortho.position.clone().sub(this.controls.target).normalize()
      const halfHeight = (this.ortho.top - this.ortho.bottom) / 2 / this.ortho.zoom
      const distance = halfHeight / Math.tan(THREE.MathUtils.degToRad(this.perspective.fov / 2))
      this.perspective.position.copy(this.controls.target).addScaledVector(dir, distance)
      this.camera = this.perspective
    }
    this.studioLights.removeFromParent()
    this.camera.add(this.studioLights)
    this.controls.object = this.camera
    this.gizmo.camera = this.camera
    // Documented as reassignable; missing from the type definitions.
    ;(this.viewHelper as ViewHelper & { camera: THREE.Camera }).camera = this.camera
    this.resize()
    this.controls.update()
  }

  // ── Generation preview (B6.5) ───────────────────────────────────────────
  /** Visual particles for providers that stream no geometry. */
  previewStart(tint?: number): void {
    if (tint != null) this.preview.setTint(tint)
    this.preview.startVisual()
  }

  /** Real progress only (null = unknown, keeps the current state). */
  previewProgress(progress: number | null): void {
    this.preview.setProgress(progress)
  }

  /** Real intermediate points, already in the exported GLB's space (the importer keeps it as-is). */
  previewPoints(positions: Float32Array, colors?: Float32Array): void {
    this.preview.setPoints(positions, colors)
  }

  /** Flows the preview onto the imported nodes and fades it out. */
  previewFinish(nodeIds: readonly string[], done?: () => void): void {
    const objs = nodeIds.map((id) => this.sync.objectFor(id)).filter((o): o is THREE.Object3D => !!o)
    this.preview.toSurface(objs, done)
  }

  previewClear(): void {
    this.preview.clear()
  }

  get previewActive(): boolean {
    return this.preview.active
  }

  /** Current view without the outline or the axes helper (thumbnails, AI captures). */
  screenshot(): string {
    this.renderer.render(this.scene, this.camera)
    const url = this.renderer.domElement.toDataURL('image/png')
    this.renderOverlays()
    return url
  }

  dispose(): void {
    const canvas = this.renderer.domElement
    canvas.removeEventListener('pointerdown', this.onViewHelperDown, { capture: true })
    canvas.removeEventListener('pointerdown', this.onGizmoMark, { capture: true })
    canvas.removeEventListener('pointermove', this.onTrackPointer, { capture: true })
    canvas.removeEventListener('pointerdown', this.onBoxDown, { capture: true })
    canvas.removeEventListener('pointerdown', this.onKnifeDown, { capture: true })
    canvas.removeEventListener('pointerup', this.onKnifeUp, { capture: true })
    this.endKnife(false)
    this.endBox(null)
    canvas.removeEventListener('pointerdown', this.onPointerDown)
    canvas.removeEventListener('pointerup', this.onPointerUp)
    canvas.removeEventListener('pointerdown', this.onSculptDown, { capture: true })
    canvas.removeEventListener('pointermove', this.onSculptMove)
    canvas.removeEventListener('pointerup', this.onSculptUp)
    canvas.removeEventListener('pointerleave', this.onSculptLeave)
    this.setSculpt(null)
    this.paint.dispose()
    this.weights.dispose()
    this.seams.dispose()
    this.retopo.dispose()
    this.heatmap.dispose()
    this.problems.dispose()
    this.renderer.setAnimationLoop(null)
    this.observer.disconnect()
    this.gizmo.detach()
    this.gizmo.dispose()
    this.controls.dispose()
    applyShading(this.content, 'lit') // restore real materials before disposing
    this.editOverlay.dispose()
    this.preview.dispose()
    this.timer.dispose()
    this.helpers.dispose()
    this.outline.dispose()
    this.env?.dispose()
    this.customEnv?.map?.dispose()
    this.customEnv?.lit?.dispose()
    this.viewHelper.dispose()
    this.sync.dispose()
    this.renderer.dispose()
    canvas.remove()
  }

  // ── Internals ───────────────────────────────────────────────────────────
  private reattachGizmo(): void {
    if (this.edit) {
      // Edit mode: only translate, on the element selection.
      const hasSelection = this.edit.selection.length > 0 && !!this.editProxy.parent
      if (this.gizmoMode && hasSelection) {
        this.gizmo.setMode('translate')
        if (this.gizmo.object !== this.editProxy) this.gizmo.attach(this.editProxy)
      } else this.gizmo.detach()
      return
    }
    const targets = this.gizmoTargets()
    const obj = targets.length > 1 ? this.pivot : this.activeId ? this.sync.objectFor(this.activeId) : undefined
    if (!this.gizmoMode || !obj) {
      this.gizmo.detach()
      return
    }
    // Never move the pivot under the cursor mid-drag (the document updates on every move).
    if (obj === this.pivot && !this.multiDrag) this.placePivot(targets)
    this.gizmo.setMode(this.gizmoMode)
    if (this.gizmo.object !== obj) this.gizmo.attach(obj)
  }

  /** Selected objects without a selected ancestor (moving a parent already moves its children). */
  private gizmoTargets(): { id: string; object: THREE.Object3D }[] {
    const objects = this.selectionIds
      .map((id) => ({ id, object: this.sync.objectFor(id) }))
      .filter((t): t is { id: string; object: THREE.Object3D } => !!t.object)
    const set = new Set(objects.map((t) => t.object))
    return objects.filter(({ object }) => {
      let covered = false
      object.traverseAncestors((a) => {
        if (set.has(a)) covered = true
      })
      return !covered
    })
  }

  private placePivot(targets: { object: THREE.Object3D }[]): void {
    if (!this.pivot.parent) this.scene.add(this.pivot)
    const center = new THREE.Vector3()
    const p = new THREE.Vector3()
    for (const { object } of targets) center.add(object.getWorldPosition(p))
    center.divideScalar(Math.max(1, targets.length))
    const active = (this.activeId && this.sync.objectFor(this.activeId)) || targets[0]?.object
    this.pivot.position.copy(center)
    if (active) active.getWorldQuaternion(this.pivot.quaternion)
    this.pivot.scale.set(1, 1, 1)
    this.pivot.updateMatrixWorld()
  }

  private beginMultiDrag(): void {
    this.pivot.updateMatrixWorld()
    const start = new Map<string, THREE.Matrix4>()
    for (const { id, object } of this.gizmoTargets()) {
      object.updateWorldMatrix(true, false)
      start.set(id, object.matrixWorld.clone())
    }
    this.multiDrag = { pivot0: this.pivot.matrixWorld.clone(), start }
  }

  /** Applies the pivot's change since drag start to every target, in world space, then back to each parent's space. */
  private applyMultiDrag(): void {
    const drag = this.multiDrag
    if (!drag || !this.dragId) return
    this.pivot.updateMatrixWorld()
    const delta = this.pivot.matrixWorld.clone().multiply(drag.pivot0.clone().invert())
    const items: { id: string; transform: Transform }[] = []
    const local = new THREE.Matrix4()
    const pos = new THREE.Vector3()
    const quat = new THREE.Quaternion()
    const scl = new THREE.Vector3()
    const euler = new THREE.Euler()
    for (const [id, w0] of drag.start) {
      const object = this.sync.objectFor(id)
      if (!object) continue
      local.multiplyMatrices(delta, w0)
      if (object.parent) {
        object.parent.updateWorldMatrix(true, false)
        local.premultiply(object.parent.matrixWorld.clone().invert())
      }
      local.decompose(pos, quat, scl)
      euler.setFromQuaternion(quat, object.rotation.order)
      items.push({ id, transform: { position: [pos.x, pos.y, pos.z], rotation: [euler.x, euler.y, euler.z], scale: [scl.x, scl.y, scl.z] } })
    }
    if (items.length) this.callbacks.onTransformMany?.(items, this.dragId)
  }

  private syncOrthoFromPerspective(): void {
    const distance = this.perspective.position.distanceTo(this.controls.target)
    const halfHeight = distance * Math.tan(THREE.MathUtils.degToRad(this.perspective.fov / 2))
    this.ortho.position.copy(this.perspective.position)
    this.ortho.quaternion.copy(this.perspective.quaternion)
    this.ortho.zoom = 1
    const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight)
    this.ortho.left = -halfHeight * aspect
    this.ortho.right = halfHeight * aspect
    this.ortho.top = halfHeight
    this.ortho.bottom = -halfHeight
    this.ortho.updateProjectionMatrix()
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container
    if (w === 0 || h === 0) return
    this.renderer.setSize(w, h)
    this.outline.setSize(w, h, this.renderer.getPixelRatio())
    this.preview.setPixelScale(h)
    this.perspective.aspect = w / h
    this.perspective.updateProjectionMatrix()
    const halfHeight = (this.ortho.top - this.ortho.bottom) / 2
    if (halfHeight > 0) {
      this.ortho.left = -halfHeight * (w / h)
      this.ortho.right = halfHeight * (w / h)
      this.ortho.updateProjectionMatrix()
    }
  }

  /** Selection outline and axes helper, drawn over the frame just rendered. */
  private renderOverlays(): void {
    this.outline.render(this.renderer, this.scene, this.camera)
    const autoClear = this.renderer.autoClear
    this.renderer.autoClear = false
    this.problems.drawOnTop(this.renderer, this.camera) // the outline would hide problem edges on the silhouette
    this.renderer.clearDepth()
    this.viewHelper.render(this.renderer)
    this.renderer.autoClear = autoClear
  }

  private inViewHelper(e: PointerEvent): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const size = 128 // ViewHelper's fixed size (px)
    const { top, right } = this.viewHelper.location
    const x = e.clientX - (rect.right - (right ?? 0) - size)
    const y = e.clientY - (rect.top + (top ?? 0))
    return x >= 0 && y >= 0 && x <= size && y <= size
  }

  private onTrackPointer = (e: PointerEvent) => {
    this.pointerNdc.copy(this.ndc(e))
  }

  /** Object snapping: only a single object dragged with the move gizmo (not edit mode, not a multi-selection). */
  private beginObjectSnap(): void {
    const obj = this.gizmo.object
    this.snapping = this.snapTarget !== 'increment' && this.gizmoMode === 'translate' && !!obj && obj !== this.pivot && obj !== this.editProxy && obj.userData[NODE_ID] !== undefined
    if (!this.snapping || !obj) return
    const candidates: THREE.Object3D[] = []
    for (const child of this.content.children) {
      if (child === obj || !child.visible) continue
      let inside = false
      for (let p: THREE.Object3D | null = obj.parent; p; p = p.parent) if (p === child) inside = true
      // A parent of the dragged object would always be under the pointer: only its other children count.
      if (inside) child.traverse((o) => o !== child && o !== obj && o.userData[NODE_ID] !== undefined && !isAncestor(o, obj) && !isAncestor(obj, o) && candidates.push(o))
      else candidates.push(child)
    }
    this.objectSnap.begin(obj, candidates)
  }

  private applyObjectSnap(obj: THREE.Object3D, target: Exclude<SnapTarget, 'increment'>): void {
    const delta = this.objectSnap.offset(obj, this.pointerNdc, this.camera, target)
    if (!delta) return
    const world = obj.getWorldPosition(new THREE.Vector3()).add(delta)
    obj.position.copy(obj.parent ? obj.parent.worldToLocal(world) : world)
    obj.updateMatrixWorld(true)
  }

  private onGizmoMark = (e: PointerEvent) => {
    if (e.button === 0 && this.gizmo.axis && this.gizmo.object) markGizmoPress(e)
  }

  private onViewHelperDown = (e: PointerEvent) => {
    if (e.button !== 0 || !this.inViewHelper(e)) return
    this.viewHelperDown = true
    e.stopImmediatePropagation()
  }

  // ── Knife (edit mode): click points, Enter/double-click cuts, Esc/right-click cancels ──
  private knife: { points: [number, number][]; hover: [number, number] | null; svg: SVGSVGElement; line: SVGPolylineElement } | null = null

  /** Starts drawing a knife line (edit mode only). */
  startKnife(): boolean {
    if (!this.edit || this.knife) return !!this.knife
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('class', 'viewport-knife')
    const line = document.createElementNS(ns, 'polyline')
    svg.appendChild(line)
    this.container.appendChild(svg)
    this.knife = { points: [], hover: null, svg, line }
    this.renderer.domElement.style.cursor = 'crosshair'
    window.addEventListener('pointermove', this.onKnifeMove)
    window.addEventListener('keydown', this.onKnifeKey, { capture: true })
    this.callbacks.onKnifeState?.(true)
    return true
  }

  get knifeActive(): boolean {
    return !!this.knife
  }

  private onKnifeDown = (e: PointerEvent) => {
    if (!this.knife) return
    e.stopImmediatePropagation()
    e.preventDefault()
    if (e.button === 2) return this.endKnife(false)
    if (e.button !== 0) return
    const last = this.knife.points[this.knife.points.length - 1]
    if (e.detail >= 2 || (last && Math.hypot(last[0] - e.clientX, last[1] - e.clientY) <= CLICK_TOLERANCE)) return this.endKnife(true)
    this.knife.points.push([e.clientX, e.clientY])
    this.drawKnife()
  }

  private onKnifeUp = (e: PointerEvent) => {
    if (this.knife) e.stopImmediatePropagation()
  }

  private onKnifeMove = (e: PointerEvent) => {
    if (!this.knife) return
    this.knife.hover = [e.clientX, e.clientY]
    this.drawKnife()
  }

  private onKnifeKey = (e: KeyboardEvent) => {
    if (!this.knife) return
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      this.endKnife(e.key === 'Enter')
    }
  }

  private drawKnife(): void {
    const k = this.knife
    if (!k) return
    const rect = this.container.getBoundingClientRect()
    const pts = k.hover && k.points.length ? [...k.points, k.hover] : k.points
    k.line.setAttribute('points', pts.map(([x, y]) => `${x - rect.left},${y - rect.top}`).join(' '))
  }

  /** Leaves knife mode; `cut` applies the drawn line. */
  private endKnife(cut: boolean): void {
    const k = this.knife
    if (!k) return
    this.knife = null
    k.svg.remove()
    this.renderer.domElement.style.cursor = ''
    window.removeEventListener('pointermove', this.onKnifeMove)
    window.removeEventListener('keydown', this.onKnifeKey, { capture: true })
    this.callbacks.onKnifeState?.(false)
    const edit = this.edit
    const target = edit ? this.sync.objectFor(edit.nodeId) : undefined
    if (!cut || !edit || !target || k.points.length < 2) return
    const canvas = this.renderer.domElement.getBoundingClientRect()
    const path = k.points.map(([x, y]) => [((x - canvas.left) / canvas.width) * 2 - 1, -(((y - canvas.top) / canvas.height) * 2 - 1)] as [number, number])
    target.updateWorldMatrix(true, false)
    // The camera in the object's space, so edges hidden behind the mesh are not cut.
    const toLocal = target.matrixWorld.clone().invert()
    const cam = this.camera as THREE.PerspectiveCamera | THREE.OrthographicCamera
    const view = (cam as THREE.PerspectiveCamera).isPerspectiveCamera
      ? { eye: cam.getWorldPosition(new THREE.Vector3()).applyMatrix4(toLocal).toArray() as [number, number, number] }
      : { dir: cam.getWorldDirection(new THREE.Vector3()).transformDirection(toLocal).toArray() as [number, number, number] }
    this.callbacks.onKnife?.(path, this.viewProjection().multiply(target.matrixWorld).elements.slice(), view)
  }

  // ── Rectangle selection (Ctrl + drag; Shift adds) ───────────────────────
  private onBoxDown = (e: PointerEvent) => {
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey) || this.sculpt || this.paint.active || this.weights.active || this.gizmo.axis) return
    e.stopImmediatePropagation() // no orbit/pan while drawing the rectangle
    const el = document.createElement('div')
    el.className = 'viewport-box-select'
    this.container.appendChild(el)
    this.box = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, el }
    this.placeBox()
    window.addEventListener('pointermove', this.onBoxMove)
    window.addEventListener('pointerup', this.onBoxUp)
  }

  private onBoxMove = (e: PointerEvent) => {
    if (!this.box) return
    this.box.x1 = e.clientX
    this.box.y1 = e.clientY
    this.placeBox()
  }

  private onBoxUp = (e: PointerEvent) => this.endBox(e)

  private placeBox(): void {
    const b = this.box
    if (!b) return
    const rect = this.container.getBoundingClientRect()
    Object.assign(b.el.style, {
      left: `${Math.min(b.x0, b.x1) - rect.left}px`,
      top: `${Math.min(b.y0, b.y1) - rect.top}px`,
      width: `${Math.abs(b.x1 - b.x0)}px`,
      height: `${Math.abs(b.y1 - b.y0)}px`,
    })
  }

  /** Finishes the rectangle (`e` null = cancelled). */
  private endBox(e: PointerEvent | null): void {
    const b = this.box
    window.removeEventListener('pointermove', this.onBoxMove)
    window.removeEventListener('pointerup', this.onBoxUp)
    if (!b) return
    this.box = null
    b.el.remove()
    if (!e || Math.hypot(b.x1 - b.x0, b.y1 - b.y0) <= CLICK_TOLERANCE) return
    const canvas = this.renderer.domElement.getBoundingClientRect()
    const r = rectFromClient(b.x0 - canvas.left, b.y0 - canvas.top, b.x1 - canvas.left, b.y1 - canvas.top, canvas.width, canvas.height)
    if (this.edit) this.boxSelectElements(r, e.shiftKey)
    else this.boxSelectNodes(r, e.shiftKey)
  }

  private viewProjection(): THREE.Matrix4 {
    this.camera.updateMatrixWorld()
    return new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse)
  }

  private boxSelectElements(r: NdcRect, additive: boolean): void {
    const edit = this.edit
    const target = edit ? this.sync.objectFor(edit.nodeId) : undefined
    if (!edit || !target) return
    target.updateWorldMatrix(true, false)
    const m = this.viewProjection().multiply(target.matrixWorld)
    this.callbacks.onEditBoxSelect?.(elementsInRect(edit.mesh, edit.mode, m.elements, r), additive)
  }

  private boxSelectNodes(r: NdcRect, additive: boolean): void {
    const vp = this.viewProjection()
    const ids: string[] = []
    const m = new THREE.Matrix4()
    const origin = new THREE.Vector3()
    this.content.updateMatrixWorld()
    for (const [id, root] of this.sync.entries()) {
      let shown = true
      root.traverseAncestors((a) => {
        if (!a.visible) shown = false
      })
      if (!shown || !root.visible) continue
      // The node's own geometry only: child nodes are tested on their own.
      const geometry: THREE.Object3D[] = []
      const walk = (o: THREE.Object3D) => {
        if (o !== root && o.userData[NODE_ID]) return
        if (((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints) && o.visible && !o.userData.formaxHelper) geometry.push(o)
        for (const c of o.children) walk(c)
      }
      walk(root)
      const hit = geometry.length
        ? geometry.some((g) => {
            const pos = (g as THREE.Mesh).geometry?.getAttribute('position')
            return !!pos && anyPointInRect(pos.array, m.multiplyMatrices(vp, g.matrixWorld).elements, r)
          })
        : (root.getWorldPosition(origin), pointInRect(vp.elements, origin.x, origin.y, origin.z, r))
      if (hit) ids.push(id)
    }
    this.callbacks.onBoxSelect?.(ids, additive)
  }

  private onPointerDown = (e: PointerEvent) => {
    // A press that reaches here was not a paint stroke: drop any stale flag from the last one.
    this.paint.consumeStroke()
    this.weights.consumeStroke()
    if (e.button === 0) this.pointerDown = { x: e.clientX, y: e.clientY }
  }

  private onPointerUp = (e: PointerEvent) => {
    if (this.viewHelperDown) {
      this.viewHelperDown = false
      if (e.button === 0 && this.inViewHelper(e)) this.viewHelper.handleClick(e)
      return
    }
    const down = this.pointerDown
    this.pointerDown = null
    if (e.button !== 0 || !down) return
    // Neither is a paint stroke, fill or eyedropper click.
    if (this.paint.consumeStroke()) return
    if (this.weights.consumeStroke()) return
    if (this.seams.consumeClick()) return
    if (this.retopo.consumeClick()) return
    // A sculpt stroke is not a click either.
    if (this.strokeHappened) {
      this.strokeHappened = false
      return
    }
    // A gizmo drag ends with a pointerup too: never treat it as a click.
    if (this.justDragged) {
      this.justDragged = false
      return
    }
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_TOLERANCE) return
    if (this.gizmo.axis) return // clicked on the gizmo itself
    if (this.edit) {
      this.callbacks.onEditPick(this.pickElement(e), e.shiftKey)
      return
    }
    this.callbacks.onPick(pickNode(e, this.renderer.domElement, this.camera, this.content), e.shiftKey)
  }

  private readonly raycaster = new THREE.Raycaster()

  private pickElement(e: PointerEvent): number | string | null {
    const edit = this.edit
    const target = edit ? this.sync.objectFor(edit.nodeId) : undefined
    if (!edit || !(target instanceof THREE.Mesh)) return null
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(ndc, this.camera)
    const hit = this.raycaster.intersectObject(target, false)[0]
    if (!hit || hit.faceIndex == null) return null
    return elementFromHit(edit.mesh, edit.faceOfTriangle, edit.mode, hit.faceIndex, target.worldToLocal(hit.point.clone()))
  }
}

/** True when `a` is `b` or one of its ancestors. */
function isAncestor(a: THREE.Object3D, b: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = b; p; p = p.parent) if (p === a) return true
  return false
}
