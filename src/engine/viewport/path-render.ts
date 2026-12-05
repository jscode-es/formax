import * as THREE from 'three'
import { GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer'
import type { RenderRequest } from '@/core/render/render-types'
import type { RenderScene } from './final-render'
import { createFrameVideoEncoder } from './video-encoder'

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)))

/** Frame rate and length of a full turntable turn (the raster turntable uses the same). */
export const TURNTABLE_FPS = 30
export const TURNTABLE_SECONDS_PER_TURN = 6

/**
 * Path-traced still or turntable (B13.2) with three-gpu-pathtracer 0.0.28 (MIT, WebGL 2; the later versions
 * are WebGPU-only and need a newer three.js): physically based light transport (soft shadows,
 * bounce light, reflections, refraction), accumulated for `req.samples` samples per pixel on its
 * own renderer. The environment is the document's panorama, or a neutral studio gradient.
 * A turntable renders every frame to `req.samples` and encodes it with WebCodecs (ADR 0016): it is
 * not real time, so the video plays at the right speed however long each frame takes.
 */
export async function pathTraceRender(src: RenderScene, req: RenderRequest, onProgress?: (f: number) => void, signal?: AbortSignal): Promise<Blob | null> {
  const transparent = req.background === 'transparent'
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: transparent, preserveDrawingBuffer: true })
  const max = renderer.capabilities.maxTextureSize
  const w = Math.min(max, Math.max(16, Math.round(req.width))), h = Math.min(max, Math.max(16, Math.round(req.height)))
  renderer.setPixelRatio(1)
  renderer.setSize(w, h, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = Math.pow(2, req.exposure)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.setClearColor(0x000000, transparent ? 0 : 1)

  const { scene } = src
  const hidden: THREE.Object3D[] = []
  scene.traverse((o) => {
    if (o.userData.formaxHelper && o.visible) hidden.push(o)
  })
  for (const o of hidden) o.visible = false
  const prev = { background: scene.background, environment: scene.environment, intensity: scene.environmentIntensity, envRot: scene.environmentRotation.clone(), bgRot: scene.backgroundRotation.clone() }
  const prevDefault = src.defaultLights?.visible
  // The raster studio light is a prefiltered cube map; the path tracer needs an equirect: a gradient sky.
  const studio = src.environmentMap ? null : new GradientEquirectTexture(512)
  if (studio) {
    studio.topColor.set(0xffffff)
    studio.bottomColor.set(0x5d6066)
    studio.exponent = 2
    studio.update()
  }
  const env = src.environmentMap ?? studio
  let tracer: WebGLPathTracer | null = null
  src.litShading(true)
  try {
    if (src.defaultLights) src.defaultLights.visible = true
    scene.environment = req.environment ? env : null
    scene.environmentIntensity = req.environmentIntensity
    scene.background = req.background === 'environment' ? env : req.background === 'color' ? new THREE.Color(req.backgroundColor) : null
    const turn = src.environmentRotation ?? 0
    scene.environmentRotation.set(0, turn, 0)
    scene.backgroundRotation.set(0, turn, 0)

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
    cam.updateMatrixWorld()

    tracer = new WebGLPathTracer(renderer)
    tracer.minSamples = 0
    tracer.renderDelay = 0
    tracer.fadeDuration = 0
    tracer.dynamicLowRes = false
    tracer.renderScale = 1
    tracer.renderToCanvas = true
    tracer.rasterizeScene = false
    tracer.tiles.set(2, 2)
    // Synchronous BVH build (setSceneAsync needs a BVH worker): a short pause before sampling.
    tracer.setScene(scene, cam)

    const target = Math.max(1, req.samples)
    const pathTracer = tracer
    const accumulate = async (report: (f: number) => void) => {
      // One whole sample per animation frame: each renderSample() call draws one of the tiles.
      const tiles = pathTracer.tiles.x * pathTracer.tiles.y
      while (pathTracer.samples < target && !signal?.aborted) {
        for (let t = 0; t < tiles && pathTracer.samples < target; t++) pathTracer.renderSample()
        report(Math.min(1, pathTracer.samples / target))
        await nextFrame()
      }
    }

    if (!req.turntableDegrees) {
      await accumulate((f) => onProgress?.(f))
      if (signal?.aborted) return null
      onProgress?.(1)
      return await new Promise<Blob | null>((resolve) => renderer.domElement.toBlob(resolve, 'image/png'))
    }

    // Turntable: the camera orbits the target; a full turn excludes its last frame (= the first),
    // so the video loops without a repeated frame.
    const encoder = await createFrameVideoEncoder(w, h, TURNTABLE_FPS)
    if (!encoder) throw new Error('this computer cannot encode VP8/VP9 video (WebCodecs)')
    try {
      const full = req.turntableDegrees >= 360
      const frames = Math.max(2, Math.round((req.turntableDegrees / 360) * TURNTABLE_FPS * TURNTABLE_SECONDS_PER_TURN))
      const step = THREE.MathUtils.degToRad(req.turntableDegrees) / (full ? frames : frames - 1)
      const offset = cam.position.clone().sub(src.target)
      const axis = new THREE.Vector3(0, 1, 0)
      for (let i = 0; i < frames && !signal?.aborted; i++) {
        cam.position.copy(src.target).add(offset.clone().applyAxisAngle(axis, step * i))
        cam.lookAt(src.target)
        tracer.updateCamera() // also restarts the accumulation
        await accumulate((f) => onProgress?.((i + f) / frames))
        if (signal?.aborted) break
        await encoder.addFrame(renderer.domElement, i)
      }
      if (signal?.aborted) return null
      const video = await encoder.finish()
      onProgress?.(1)
      return video
    } finally {
      encoder.close()
    }
  } finally {
    for (const o of hidden) o.visible = true
    scene.background = prev.background
    scene.environment = prev.environment
    scene.environmentIntensity = prev.intensity
    scene.environmentRotation.copy(prev.envRot)
    scene.backgroundRotation.copy(prev.bgRot)
    if (src.defaultLights && prevDefault !== undefined) src.defaultLights.visible = prevDefault
    src.litShading(false)
    tracer?.dispose()
    studio?.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
