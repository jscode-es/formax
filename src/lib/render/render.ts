/**
 * Final renders (B13.2) and scene lights/cameras (B13.1) from the app side: builds the request
 * from Render options, asks where to save, runs it as a job (progress, cancel) and writes the file.
 */
import { addCamera, addLight, addThreePointLights, setEnvironmentMap } from '@/core/commands/scene-commands'
import { createTexture } from '@/core/project/factory'
import { coreEvents } from '@/core/events/emitter'
import type { RenderRequest } from '@/core/render/render-types'
import i18n from '@/i18n'
import { runJob } from '@/lib/jobs/queue'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useTimelineStore } from '@/stores/timeline-store'
import { frameNames, packSpriteSheet, sheetJson, type SpriteFrame } from '@/geometry/raster/sprite-sheet'
import { encodePng } from '@/lib/paint/texture-io'
import { spriteFrameList } from './sprite-frames'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`render.${key}`] as T | undefined) ?? fallback
const doc = () => useDocumentStore.getState()

/** Camera to render from: the selected camera, else the first one in the scene, else the viewport. */
function renderCamera(): string | null {
  const scene = doc().history.present.scene
  const active = doc().selection.activeId
  if (active && scene.nodes[active]?.kind === 'camera') return active
  return Object.values(scene.nodes).find((n) => n.kind === 'camera' && n.visible)?.id ?? null
}

export function renderRequest(turntableDegrees = 0): RenderRequest {
  const bg = opt<string>('background', 'hdri')
  return {
    width: opt('resolutionWidth', 1920),
    height: opt('resolutionHeight', 1080),
    cameraId: renderCamera(),
    background: bg === 'color' ? 'color' : bg === 'transparent' ? 'transparent' : 'environment',
    backgroundColor: opt('backgroundColor', '#202228'),
    exposure: opt('exposure', 0),
    shadows: opt('shadows', true),
    environment: opt('environmentLight', true),
    environmentIntensity: opt('environmentIntensity', 0.6),
    samples: opt('samples', 128),
    engine: opt<string>('engine', 'raster') === 'pathtracing' ? 'pathtracing' : 'raster',
    turntableDegrees,
  }
}

/**
 * Renders on the mounted viewport's scene (render:still). Null when no viewport is mounted or the
 * render was cancelled; the render itself fails with an error.
 */
export function renderWithViewport(request: RenderRequest, options: { signal?: AbortSignal; onProgress?: (f: number) => void } = {}): Promise<Blob | null> {
  return new Promise<Blob | null>((resolve) => {
    let accepted = false
    coreEvents.emit('render:still', {
      request,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.onProgress ? { onProgress: options.onProgress } : {}),
      accept: () => (accepted = true),
      resolve,
    })
    // No viewport mounted (should not happen in the workbench). The render itself is async:
    // only a missing listener resolves early.
    if (!accepted) resolve(null)
  })
}

export async function renderToFile(turntable: boolean): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  if (turntable && typeof MediaRecorder === 'undefined') return void toast.error(t('render.videoUnsupported'))
  const ext = turntable ? 'webm' : 'png'
  const base = doc().history.present.name || t('project.untitled')
  const file = await api.fs.showSaveDialog({
    title: t(turntable ? 'render.saveTurntable' : 'render.saveImage'),
    defaultPath: `${base}${turntable ? ' 360' : ''}.${ext}`,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  })
  if (!file) return
  const request = renderRequest(turntable ? 360 : 0)
  const name = file.split(/[\\/]/).pop() ?? file
  const blob = await runJob(
    {
      labelKey: turntable ? 'render.jobTurntable' : 'render.jobImage',
      labelParams: { width: request.width, height: request.height },
      run: ({ signal, setProgress }) =>
        renderWithViewport(request, { signal, onProgress: setProgress }).then((b) => {
          if (!b && !signal.aborted) throw new Error('render failed')
          return b
        }),
    },
    { desktopOnSuccess: true },
  )
  if (!blob) return
  await api.fs.writeFile(file, new Uint8Array(await blob.arrayBuffer()))
  toast.success(t('render.saved', { name }))
}

export function addSceneLight(type: 'directional' | 'point' | 'spot' = 'point'): void {
  doc().execute(addLight(type, t(`render.lights.${type}`)))
}

export function addThreePoint(): void {
  doc().execute(addThreePointLights({ group: t('render.threePoint'), key: t('render.keyLight'), fill: t('render.fillLight'), rim: t('render.rimLight') }))
}

/** New camera where the viewport is looking from. */
export function addViewCamera(): void {
  coreEvents.emit('viewport:camera', {
    resolve: (view) => {
      const transform = view ? { position: view.position, rotation: view.rotation } : { position: [4, 3, 6] as [number, number, number] }
      doc().execute(addCamera(t('render.camera'), transform, view?.fov ?? 45))
    },
  })
}

const ENV_MIME: Record<string, string> = { hdr: 'image/vnd.radiance', exr: 'image/x-exr', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
/** Above this an environment map makes project files slow to save and open. */
const ENV_WARN_BYTES = 64 * 1024 * 1024

/** Render › Environment › Load: an equirectangular panorama (.hdr/.exr best) lights the scene. */
export async function loadEnvironmentMap(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const [path] = await api.fs.showOpenDialog({ title: t('render.loadHdriTitle'), filters: [{ name: t('render.hdriFiles'), extensions: Object.keys(ENV_MIME) }] })
  if (!path) return
  const name = path.split(/[\\/]/).pop() ?? 'environment'
  const mime = ENV_MIME[name.split('.').pop()?.toLowerCase() ?? '']
  if (!mime) return void toast.error(t('material.unsupported'))
  const data = await api.fs.readFile(path)
  if (data.byteLength > ENV_WARN_BYTES) toast.warning(t('render.hdriLarge', { mb: Math.round(data.byteLength / 1048576) }))
  doc().execute(setEnvironmentMap(createTexture(name, mime, data)))
  toast.success(t('render.hdriLoaded', { name }))
}

/** Back to the built-in studio environment. */
export function clearEnvironmentMap(): void {
  if (!doc().history.present.scene.environmentMap) return
  doc().execute(setEnvironmentMap(null))
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))

async function blobPixels(blob: Blob): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none' })
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(bitmap, 0, 0)
    return { data: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data, width: bitmap.width, height: bitmap.height }
  } finally {
    bitmap.close()
  }
}

/**
 * Render › Sprite sheet (B15.2): renders every frame of the timeline range with a transparent
 * background at a small size and packs them into a PNG + JSON (same format as Design 2D).
 */
export async function renderSpriteSheet(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const tl = useTimelineStore.getState()
  const frames = spriteFrameList(tl.start, tl.end, opt('spriteStep', 1))
  if (!frames.length) return
  const base = doc().history.present.name || t('project.untitled')
  const file = await api.fs.showSaveDialog({ title: t('render.saveSpriteSheet'), defaultPath: `${base} sheet.png`, filters: [{ name: 'PNG', extensions: ['png'] }], companions: ['json'] })
  if (!file) return
  const full = renderRequest(0)
  const width = Math.max(16, Math.round(opt('spriteSize', 256)))
  const height = Math.max(16, Math.round((width * full.height) / Math.max(1, full.width)))
  const request: RenderRequest = { ...full, width, height, background: 'transparent', engine: 'raster' }
  const restore = tl.current
  const names = frameNames(frames.map((f) => `frame_${String(f).padStart(4, '0')}`))
  const sprites = await runJob(
    {
      labelKey: 'render.jobSpriteSheet',
      labelParams: { n: frames.length },
      run: async ({ signal, setProgress }) => {
        const out: SpriteFrame[] = []
        try {
          for (let i = 0; i < frames.length; i++) {
            if (signal.aborted) return null
            useTimelineStore.getState().setCurrent(frames[i]!)
            await nextFrame() // let the pose reach the viewport scene
            await nextFrame()
            const blob = await renderWithViewport(request, { signal })
            if (!blob) {
              if (signal.aborted) return null
              throw new Error('render failed')
            }
            out.push({ name: names[i]!, ...(await blobPixels(blob)) })
            setProgress((i + 1) / frames.length)
          }
        } finally {
          useTimelineStore.getState().setCurrent(restore)
        }
        return out
      },
    },
    { desktopOnSuccess: true },
  )
  if (!sprites?.length) return
  const sheet = packSpriteSheet(sprites, {
    columns: Math.max(0, Math.round(opt('spriteColumns', 0))),
    padding: Math.max(0, Math.round(opt('spritePadding', 2))),
    trim: opt('spriteTrim', false),
    powerOfTwo: opt('spritePowerOfTwo', false),
  })
  if (sheet.width > 16384 || sheet.height > 16384) return void toast.error(t('design2d.sheetTooBig', { w: sheet.width, h: sheet.height }))
  const name = file.split(/[\\/]/).pop() ?? file
  await api.fs.writeFile(file, encodePng(sheet.data, sheet.width, sheet.height))
  await api.fs.writeFile(file.replace(/\.png$/i, '') + '.json', new TextEncoder().encode(sheetJson(sheet, name, Math.round(tl.fps / Math.max(1, Math.round(opt('spriteStep', 1)))) || undefined)))
  toast.success(t('render.spriteSheetSaved', { n: sprites.length, name, w: sheet.width, h: sheet.height }))
}
