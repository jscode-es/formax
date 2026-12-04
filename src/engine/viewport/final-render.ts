import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { RenderRequest } from '@/core/render/render-types'
import { prefilterEnvironment } from './environment-map'
import { pathTraceStill, pathTracingSupported } from './path-render'

/** Studio environment (image-based light) built from three's procedural room: no files, any GPU. */
export function studioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const texture = pmrem.fromScene(room, 0.04).texture
  room.dispose()
  pmrem.dispose()
  return texture
}

export interface RenderScene {
  scene: THREE.Scene
  content: THREE.Object3D
  /** Camera to render from (already placed); its aspect is adjusted to the output. */
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera
  /** Orbit center for turntables. */
  target: THREE.Vector3
  /** Default lights to use when the document has none (null = the document has lights). */
  defaultLights: THREE.Object3D | null
  /** The document's equirectangular environment map (null = the built-in studio). */
  environmentMap?: THREE.Texture | null
  /** Its rotation around Y (radians). */
  environmentRotation?: number
  /** Puts the real materials on (and back afterwards). */
  litShading: (on: boolean) => void
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Final render (B13.2) on its own WebGL renderer, so the viewport never flickers or resizes:
 * tone mapping (ACES) with exposure, shadows, studio environment and background, editor helpers
 * hidden. A still is a PNG; a turntable a WebM recorded from the render canvas.
 * More than 4 samples renders at twice the size and downsamples (supersampling).
 */
export async function finalRender(src: RenderScene, req: RenderRequest, onProgress?: (f: number) => void, signal?: AbortSignal): Promise<Blob | null> {
  if (req.engine === 'pathtracing' && !req.turntableDegrees && pathTracingSupported()) return pathTraceStill(src, req, onProgress, signal)
  const transparent = req.background === 'transparent'
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: transparent, preserveDrawingBuffer: true })
  const max = renderer.capabilities.maxTextureSize
  const ss = req.samples > 4 && req.width * 2 <= max && req.height * 2 <= max ? 2 : 1
  const w = Math.min(max, Math.round(req.width)), h = Math.min(max, Math.round(req.height))
  renderer.setPixelRatio(1)
  renderer.setSize(w * ss, h * ss, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = Math.pow(2, req.exposure)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.shadowMap.enabled = req.shadows
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.setClearColor(0x000000, transparent ? 0 : 1)

  const { scene, content } = src
  // Hide editor helpers (grid, gizmo, light icons, selection boxes, cursors).
  const hidden: THREE.Object3D[] = []
  scene.traverse((o) => {
    if (o.userData.formaxHelper && o.visible) hidden.push(o)
  })
  for (const o of hidden) o.visible = false
  const prevBackground = scene.background
  const prevEnv = scene.environment
  const prevEnvIntensity = scene.environmentIntensity
  const prevEnvRotation = scene.environmentRotation.clone()
  const prevBgRotation = scene.backgroundRotation.clone()
  const prevDefault = src.defaultLights?.visible
  const shadowState: { o: THREE.Object3D; cast: boolean; receive: boolean }[] = []
  const custom = src.environmentMap ?? null
  const needEnv = req.environment || req.background === 'environment'
  const env = needEnv ? (custom ? prefilterEnvironment(renderer, custom) : studioEnvironment(renderer)) : null
  src.litShading(true)
  try {
    if (src.defaultLights) src.defaultLights.visible = true
    scene.environment = req.environment ? env : null
    scene.environmentIntensity = req.environmentIntensity
    // A loaded panorama is shown sharp behind the scene; the studio shows its prefiltered room.
    scene.background = req.background === 'environment' ? (custom ?? env) : req.background === 'color' ? new THREE.Color(req.backgroundColor) : null
    const turn = src.environmentRotation ?? 0
    scene.environmentRotation.set(0, turn, 0)
    scene.backgroundRotation.set(0, turn, 0)
    if (req.shadows) {
      const lights = [...(src.defaultLights ? [src.defaultLights] : []), content]
      for (const root of lights) {
        root.traverse((o) => {
          if (o instanceof THREE.DirectionalLight || o instanceof THREE.SpotLight || o instanceof THREE.PointLight) {
            shadowState.push({ o, cast: o.castShadow, receive: false })
            o.castShadow = true
            o.shadow.mapSize.set(2048, 2048)
            o.shadow.bias = -0.0005
            o.shadow.normalBias = 0.02
          }
        })
      }
      content.traverse((o) => {
        if (o instanceof THREE.Mesh && !o.userData.formaxHelper) {
          shadowState.push({ o, cast: o.castShadow, receive: o.receiveShadow })
          o.castShadow = o.receiveShadow = true
        }
      })
    }

    const cam = src.camera.clone() as THREE.PerspectiveCamera | THREE.OrthographicCamera
    src.camera.updateMatrixWorld()
    src.camera.matrixWorld.decompose(cam.position, cam.quaternion, cam.scale)
    if (cam instanceof THREE.PerspectiveCamera) cam.aspect = w / h
    else {
      const half = (cam.top - cam.bottom) / 2
      cam.left = -half * (w / h)
      cam.right = half * (w / h)
    }
    cam.updateProjectionMatrix()

    const out = document.createElement('canvas')
    out.width = w
    out.height = h
    const ctx = out.getContext('2d')!
    const frame = () => {
      renderer.render(scene, cam)
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(renderer.domElement, 0, 0, w, h)
    }

    if (!req.turntableDegrees) {
      frame()
      onProgress?.(1)
      return await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'))
    }

    // Turntable: the camera orbits the target; recorded in real time at 30 fps.
    const fps = 30
    const frames = Math.max(2, Math.round((req.turntableDegrees / 360) * fps * 6)) // a full turn lasts 6 s
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? 'video/webm'
    const stream = out.captureStream(0)
    const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.min(40e6, w * h * 8) })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const done = new Promise<void>((r) => (recorder.onstop = () => r()))
    recorder.start()
    const offset = cam.position.clone().sub(src.target)
    const step = THREE.MathUtils.degToRad(req.turntableDegrees) / frames
    const axis = new THREE.Vector3(0, 1, 0)
    for (let i = 0; i <= frames; i++) {
      if (signal?.aborted) break
      cam.position.copy(src.target).add(offset.clone().applyAxisAngle(axis, step * i))
      cam.lookAt(src.target)
      frame()
      track.requestFrame()
      onProgress?.(i / frames)
      await wait(1000 / fps)
    }
    recorder.stop()
    await done
    stream.getTracks().forEach((t) => t.stop())
    return signal?.aborted ? null : new Blob(chunks, { type: 'video/webm' })
  } finally {
    for (const o of hidden) o.visible = true
    for (const s of shadowState) {
      s.o.castShadow = s.cast
      if (s.o instanceof THREE.Mesh) s.o.receiveShadow = s.receive
    }
    scene.background = prevBackground
    scene.environment = prevEnv
    scene.environmentIntensity = prevEnvIntensity
    scene.environmentRotation.copy(prevEnvRotation)
    scene.backgroundRotation.copy(prevBgRotation)
    if (src.defaultLights && prevDefault !== undefined) src.defaultLights.visible = prevDefault
    src.litShading(false)
    env?.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
