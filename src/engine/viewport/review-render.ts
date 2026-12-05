import * as THREE from 'three'
import { orbitCamera, sheetLayout, type ReviewView } from '@/core/ai/art-director'
import { AI_CLAY_COLOR } from '@/core/commands/scene-commands'
import { studioEnvironment } from './final-render'

export type ReviewMode = 'clay' | 'textured'

export interface ReviewSource {
  scene: THREE.Scene
  content: THREE.Object3D
  /** Objects to review: everything else in the content is hidden while rendering. */
  targets: THREE.Object3D[]
  /** Default lights to use when the document has none (null = the document has lights). */
  defaultLights: THREE.Object3D | null
  /** Puts the real materials on (and back afterwards). */
  litShading: (on: boolean) => void
}

export interface ReviewOptions {
  views: readonly ReviewView[]
  /** Side of each view, px. */
  size: number
  modes: readonly ReviewMode[]
}

/**
 * Neutral mid-grey behind the model: shows both light and dark surfaces. Mirrors the graphite
 * palette in globals.css (a canvas cannot read CSS variables); not a theme colour on purpose,
 * so the agent sees the same backdrop whatever the user's theme.
 */
const BACKDROP = '#4a4d55'
const LABEL = '#e6e7ea'
const FOV = 35

/**
 * Contact sheets of a model from several views (B6.9 art director), one per mode, rendered on
 * their own WebGL renderer so the viewport never moves or flickers. Neutral tone mapping like the
 * viewport (ADR 0019), studio light, editor helpers and every other object hidden.
 */
export async function renderReviewSheets(src: ReviewSource, opts: ReviewOptions): Promise<Blob[]> {
  const targets = src.targets
  if (!targets.length || !opts.views.length || !opts.modes.length) return []
  const box = new THREE.Box3()
  for (const o of targets) box.expandByObject(o)
  if (box.isEmpty()) return []
  const sphere = box.getBoundingSphere(new THREE.Sphere())

  const cell = Math.min(1024, Math.max(128, Math.round(opts.size)))
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(cell, cell, false)
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearColor(BACKDROP, 1)

  const { scene, content } = src
  // Only the targets (and the content's lights) are drawn.
  const keep = new Set<THREE.Object3D>()
  for (const t of targets) t.traverse((o) => keep.add(o))
  const hidden: THREE.Object3D[] = []
  scene.traverse((o) => {
    if (!o.visible) return
    if (o.userData.formaxHelper) hidden.push(o)
  })
  content.traverse((o) => {
    if (!o.visible || keep.has(o) || o.userData.formaxHelper) return
    if (o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points || o instanceof THREE.Sprite) hidden.push(o)
  })
  for (const o of hidden) o.visible = false
  const prev = { background: scene.background, environment: scene.environment, intensity: scene.environmentIntensity, lights: src.defaultLights?.visible }
  const env = studioEnvironment(renderer)
  const clay = new THREE.MeshStandardMaterial({ color: AI_CLAY_COLOR, roughness: 0.8, metalness: 0 })
  const swapped: { mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }[] = []

  src.litShading(true)
  try {
    if (src.defaultLights) src.defaultLights.visible = true
    scene.background = new THREE.Color(BACKDROP)
    scene.environment = env
    scene.environmentIntensity = 0.8

    const camera = new THREE.PerspectiveCamera(FOV, 1, Math.max(sphere.radius / 100, 1e-4), sphere.radius * 100 + 10)
    const { cols, rows } = sheetLayout(opts.views.length)
    const sheets: Blob[] = []
    for (const mode of opts.modes) {
      if (mode === 'clay') {
        for (const t of targets) {
          t.traverse((o) => {
            if (o instanceof THREE.Mesh && !o.userData.formaxHelper) {
              swapped.push({ mesh: o, material: o.material })
              o.material = clay
            }
          })
        }
      }
      const out = document.createElement('canvas')
      out.width = cols * cell
      out.height = rows * cell
      const ctx = out.getContext('2d')!
      ctx.fillStyle = BACKDROP
      ctx.fillRect(0, 0, out.width, out.height)
      ctx.font = `${Math.max(12, Math.round(cell / 22))}px sans-serif`
      ctx.textBaseline = 'top'
      opts.views.forEach((view, i) => {
        const c = sphere.center
        camera.position.fromArray(orbitCamera([c.x, c.y, c.z], sphere.radius, FOV, view))
        camera.up.set(0, 1, 0)
        camera.lookAt(c)
        camera.updateMatrixWorld()
        renderer.render(scene, camera)
        const x = (i % cols) * cell, y = Math.floor(i / cols) * cell
        ctx.drawImage(renderer.domElement, x, y, cell, cell)
        ctx.fillStyle = LABEL
        ctx.fillText(`${view} · ${mode}`, x + 8, y + 6)
      })
      for (const s of swapped.splice(0)) s.mesh.material = s.material
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'))
      if (blob) sheets.push(blob)
    }
    return sheets
  } finally {
    for (const s of swapped) s.mesh.material = s.material
    for (const o of hidden) o.visible = true
    scene.background = prev.background
    scene.environment = prev.environment
    scene.environmentIntensity = prev.intensity
    if (src.defaultLights && prev.lights !== undefined) src.defaultLights.visible = prev.lights
    src.litShading(false)
    clay.dispose()
    env.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
