import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import type { Scene, Transform } from '@/core/project/types'
import { selectionCenter, selectionVertices, type Vec3 } from '@/geometry/edit/edit-mesh'
import { NODE_ID, SceneSync } from '../scene/scene-sync'
import { applyShading, type ShadingMode } from '../scene/shading'
import { EditOverlay, elementFromHit, type EditView } from './edit-overlay'
import { frameObjects } from './framing'
import { GenerationPreview } from './generation-preview'
import { pickNode } from './picking'
import { SelectionHelpers } from './selection-helpers'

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
  onTransform: (id: string, transform: Transform, dragId: string) => void
  /** Edit mode: element picked (vertex index, edge key or face index; null = empty space). */
  onEditPick: (id: number | string | null, additive: boolean) => void
  /** Edit mode: gizmo moved the element selection by `delta` (object local space) since drag start. */
  onEditTranslate: (delta: Vec3, dragId: string) => void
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
  private readonly sceneLights = new THREE.Group()
  private readonly studioLights = new THREE.Group()
  private readonly grid = new THREE.GridHelper(40, 40, 0x3a3d46, 0x24262b)
  private readonly observer: ResizeObserver
  private shading: ShadingMode = 'lit'
  private gizmoMode: GizmoMode = null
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

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: ViewportCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(window.devicePixelRatio)
    this.renderer.setClearColor(0x18191d)
    container.appendChild(this.renderer.domElement)
    const canvas = this.renderer.domElement

    this.perspective.position.set(3.2, 2.4, 4)
    this.scene.add(this.perspective, this.ortho)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.target.set(0, 0.5, 0)

    // Lights: scene lights for "lit", a camera-following studio light for "solid".
    this.sceneLights.add(new THREE.HemisphereLight(0xffffff, 0x2a2a35, 1.4))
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
      } else {
        this.dragId = null
        this.editDragStart = null
        this.justDragged = true
        this.placeEditProxy()
      }
    })
    this.gizmo.addEventListener('objectChange', () => {
      if (this.edit && this.gizmo.object === this.editProxy && this.editDragStart && this.dragId) {
        const d = this.editProxy.position.clone().sub(this.editDragStart)
        this.callbacks.onEditTranslate([d.x, d.y, d.z], this.dragId)
        return
      }
      const obj = this.gizmo.object
      const id = obj?.userData[NODE_ID] as string | undefined
      if (!obj || !id || !this.dragId) return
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

    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointerup', this.onPointerUp)

    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(container)
    this.resize()

    this.renderer.setAnimationLoop(() => {
      this.controls.update()
      this.helpers.refresh()
      this.timer.update()
      this.preview.update(Math.min(0.1, this.timer.getDelta()))
      this.renderer.render(this.scene, this.camera)
    })
  }

  // ── Document ────────────────────────────────────────────────────────────
  setDocument(scene: Scene): void {
    this.sync.update(scene)
    applyShading(this.content, this.shading)
    this.reattachGizmo()
  }

  /** Enters/updates/leaves mesh edit mode (null = object mode). */
  setEdit(state: EditState | null): void {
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
    this.helpers.update(objects, activeId)
    this.activeId = activeId
    this.reattachGizmo()
  }

  // ── View state ──────────────────────────────────────────────────────────
  setShading(mode: ShadingMode): void {
    this.shading = mode
    applyShading(this.content, mode)
    this.sceneLights.visible = mode === 'lit'
    this.studioLights.visible = mode === 'solid'
  }

  setGrid(visible: boolean): void {
    this.grid.visible = visible
  }

  setGizmo(mode: GizmoMode, space: 'world' | 'local' = 'world', snap: number | null = null): void {
    this.gizmoMode = mode
    this.gizmo.setSpace(space)
    this.gizmo.setTranslationSnap(snap)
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

  screenshot(): string {
    return this.renderer.domElement.toDataURL('image/png')
  }

  dispose(): void {
    const canvas = this.renderer.domElement
    canvas.removeEventListener('pointerdown', this.onPointerDown)
    canvas.removeEventListener('pointerup', this.onPointerUp)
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
    const obj = this.activeId ? this.sync.objectFor(this.activeId) : undefined
    if (!this.gizmoMode || !obj) {
      this.gizmo.detach()
      return
    }
    this.gizmo.setMode(this.gizmoMode)
    if (this.gizmo.object !== obj) this.gizmo.attach(obj)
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

  private onPointerDown = (e: PointerEvent) => {
    if (e.button === 0) this.pointerDown = { x: e.clientX, y: e.clientY }
  }

  private onPointerUp = (e: PointerEvent) => {
    const down = this.pointerDown
    this.pointerDown = null
    if (e.button !== 0 || !down) return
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
