/**
 * Paint › Texture (ADR 0036) from the app side: which texture the brush paints with (a built-in
 * pattern or one of the user's), the user's textures (imported or generated with AI) kept in
 * userData/paint-textures.json, and the brush texture handed to the viewport.
 */
import { newId } from '@/core/project/factory'
import { isGrey, makePattern, makeSeamless, PATTERN_IDS, type FillImage, type PatternId } from '@/geometry/paint/paint-fill'
import type { BrushTexture } from '@/engine/viewport/paint-controller'
import i18n from '@/i18n'
import { exclusiveAiTask } from '@/lib/ai/busy'
import { drawReference } from '@/lib/ai/texture'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import { useOptionsStore } from '@/stores/options-store'
import { usePaintTextureStore, type PaintTexture } from '@/stores/paint-texture-store'
import { hexToRgb } from './texture-io'

const KEY = 'paint-materials.'
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[KEY + key] as T | undefined) ?? fallback
const set = (key: string, value: string | number | boolean) => useOptionsStore.getState().setValue(KEY + key, value)

export type PaintSource = 'color' | 'pattern' | 'stamp'
export const DEFAULT_TEXTURE = 'pattern:bricks'
/** Largest side kept for the user's textures (memory and painting speed). */
const MAX_SIDE = 1024

export interface TextureEntry {
  id: string
  name: string
  image: FillImage
  custom: boolean
  /** Grey: tinted with the brush colours. */
  grey: boolean
}

const builtin = (id: PatternId): TextureEntry => ({ id: `pattern:${id}`, name: i18n.t(`paint.textures.names.${id}`), image: makePattern(id), custom: false, grey: true })

export function allTextures(): TextureEntry[] {
  return [...PATTERN_IDS.map(builtin), ...usePaintTextureStore.getState().textures.map((t) => ({ id: t.id, name: t.name, image: t.image, custom: true, grey: isGrey(t.image) }))]
}

export function findTexture(id: string): TextureEntry | undefined {
  if (id.startsWith('pattern:')) {
    const p = id.slice(8) as PatternId
    return PATTERN_IDS.includes(p) ? builtin(p) : undefined
  }
  return allTextures().find((t) => t.id === id)
}

export const paintSource = (): PaintSource => opt<PaintSource>('paintSource', 'color')
export const selectTexture = (id: string) => set('paintTexture', id)
export const setPaintSource = (s: PaintSource) => set('paintSource', s)

const diagonals = new WeakMap<Float32Array, number>()
/** Size of the mesh (bounding-box diagonal, object units), cached per positions array. */
function boundsDiagonal(positions: Float32Array): number {
  const hit = diagonals.get(positions)
  if (hit !== undefined) return hit
  const d = measure(positions)
  diagonals.set(positions, d)
  return d
}

function measure(positions: Float32Array): number {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    const k = i % 3
    if (positions[i]! < min[k]!) min[k] = positions[i]!
    if (positions[i]! > max[k]!) max[k] = positions[i]!
  }
  return Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) || 1
}

/** The texture the brush paints with on a mesh (null = flat colour). */
export function brushTexture(positions: Float32Array | null, colors: { primary: [number, number, number]; secondary?: [number, number, number] }): BrushTexture | null {
  const source = paintSource()
  if (source === 'color') return null
  const entry = findTexture(opt('paintTexture', DEFAULT_TEXTURE)) ?? findTexture(DEFAULT_TEXTURE)!
  const repeats = Math.max(0.25, opt('textureRepeats', 4))
  const projection = opt<'triplanar' | 'uv'>('textureProjection', 'triplanar')
  const tint = entry.grey && opt('textureTint', true) ? ([colors.secondary ?? hexToRgb(opt('paintColor2', '#2a2420')), colors.primary] as BrushTexture['tint']) : null
  return {
    mode: source,
    image: entry.image,
    projection,
    // Triplanar: tiles across the object's size; UV: tiles across the UV square.
    scale: projection === 'uv' ? repeats : (positions ? boundsDiagonal(positions) : 1) / repeats,
    rotation: opt('textureRotation', 0),
    tint,
  }
}

// ── The user's textures (userData/paint-textures.json) ──────────────────────
interface StoredTexture {
  id: string
  name: string
  png64: string
}

const b64 = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function file(): Promise<string | null> {
  const api = window.formax
  if (!api) return null
  return `${(await api.app.getPaths()).userData}/paint-textures.json`
}

/** Decodes image bytes to RGBA, the longest side at most MAX_SIDE. */
async function decode(bytes: Uint8Array, mime: string): Promise<FillImage> {
  const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: mime }))
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * k)), h = Math.max(1, Math.round(bitmap.height * k))
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data }
}

async function encode(img: FillImage): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(img.width, img.height)
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0)
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
}

export async function loadPaintTextures(): Promise<void> {
  if (usePaintTextureStore.getState().loaded) return
  try {
    const f = await file()
    const bytes = f ? await window.formax!.fs.readFileIfExists(f) : null
    const list = bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as StoredTexture[]) : []
    const textures: PaintTexture[] = []
    for (const t of list) {
      if (!t || typeof t.png64 !== 'string') continue
      textures.push({ id: t.id, name: t.name, image: await decode(unb64(t.png64), 'image/png') })
    }
    usePaintTextureStore.setState({ textures, loaded: true })
  } catch (err) {
    console.error('[paint-textures] load failed', err)
    usePaintTextureStore.setState({ loaded: true })
  }
}

async function save(): Promise<void> {
  const f = await file()
  if (!f) return
  const list: StoredTexture[] = []
  for (const t of usePaintTextureStore.getState().textures) list.push({ id: t.id, name: t.name, png64: b64(await encode(t.image)) })
  await window.formax!.fs.writeFile(f, new TextEncoder().encode(JSON.stringify(list)))
}

async function add(name: string, image: FillImage): Promise<void> {
  const tex: PaintTexture = { id: `custom-${newId('tex')}`, name, image }
  usePaintTextureStore.setState((s) => ({ textures: [...s.textures, tex] }))
  await save()
  selectTexture(tex.id)
  if (paintSource() === 'color') setPaintSource('pattern')
}

/** Paint › Texture › Import: any image (PNG, JPG, WebP); "Make seamless" fixes one that does not tile. */
export async function importPaintTexture(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(i18n.t('project.desktopOnly'))
  const [path] = await api.fs.showOpenDialog({ title: i18n.t('paint.textures.importTitle'), multiple: false, filters: [{ name: i18n.t('paint.brushes.images'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
  if (!path) return
  try {
    const ext = path.split('.').pop()?.toLowerCase() ?? 'png'
    const image = await decode(await api.fs.readFile(path), ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`)
    const name = path.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '')
    await add(name, image)
    toast.success(i18n.t('paint.textures.imported', { name }))
  } catch (err) {
    console.error(err)
    toast.error(i18n.t('paint.textures.importFailed'))
  }
}

/** Paint › Texture › Generate with AI: a seamless texture drawn by the local image model from a description. */
export async function generatePaintTexture(description: string): Promise<void> {
  const what = description.trim()
  if (!what) return void toast.info(i18n.t('paint.textures.needPrompt'))
  if (!window.formax) return void toast.error(i18n.t('project.desktopOnly'))
  await exclusiveAiTask('image', async () => {
    try {
      const prompt = `seamless tileable texture of ${what}, top-down flat view, even soft lighting, no shadows, no perspective, fills the whole frame, high detail material`
      const negative = 'perspective, object, frame, border, vignette, text, watermark, shadow, horizon, scene'
      const png = await drawReference(prompt, what.slice(0, 40), negative, Math.floor(Math.random() * 1_000_000))
      if (!png) return
      // The model tries to tile; blending it with itself makes sure it does.
      const image = makeSeamless(await decode(png.data, png.mime))
      await add(what.slice(0, 40), image)
      toast.success(i18n.t('paint.textures.generated', { name: what.slice(0, 40) }))
    } catch (err) {
      console.error(err)
      toast.error(i18n.t('paint.textures.generateFailed', { error: err instanceof Error ? err.message : String(err) }))
    }
  })
}

/** Makes one of the user's textures tileable (in place). */
export async function makeTextureSeamless(id: string): Promise<void> {
  const tex = usePaintTextureStore.getState().textures.find((t) => t.id === id)
  if (!tex) return
  usePaintTextureStore.setState((s) => ({ textures: s.textures.map((t) => (t.id === id ? { ...t, image: makeSeamless(t.image) } : t)) }))
  await save()
  toast.success(i18n.t('paint.textures.madeSeamless', { name: tex.name }))
}

export async function deletePaintTexture(id: string): Promise<void> {
  const tex = usePaintTextureStore.getState().textures.find((t) => t.id === id)
  if (!tex) return
  const ok = await useDialogStore.getState().askConfirm({ title: i18n.t('paint.textures.deleteTitle', { name: tex.name }), confirmLabel: i18n.t('paint.brushes.delete'), danger: true })
  if (!ok) return
  usePaintTextureStore.setState((s) => ({ textures: s.textures.filter((t) => t.id !== id) }))
  await save()
  if (opt('paintTexture', DEFAULT_TEXTURE) === id) selectTexture(DEFAULT_TEXTURE)
}
