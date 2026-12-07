/**
 * Design 2D export (B15.2): the open canvas as PNG, JPEG or WebP at a chosen scale, and sprite
 * sheets that pack the open canvas's visible layers (one frame per layer, e.g. an animation
 * drawn layer by layer) or every canvas of the project (one sprite each) into one PNG with a
 * JSON description (TexturePacker "JSON hash", read by Phaser, PixiJS and Godot importers;
 * Unity and Godot can also slice it by its grid).
 */
import type { Canvas2DDoc } from '@/core/project/types'
import { CanvasSession, type Layer2D } from '@/geometry/raster/canvas-session'
import { frameNames, packSpriteSheet, sheetJson, type SpriteFrame } from '@/geometry/raster/sprite-sheet'
import i18n from '@/i18n'
import { flushPendingEdits } from '@/lib/document/pending-edits'
import { toast } from '@/lib/notify/toast'
import { decodeTexture, encodePng } from '@/lib/paint/texture-io'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { activeCanvas } from './canvas-mode'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`design-2d.${key}`] as T | undefined) ?? fallback

type ImageFormat = 'png' | 'jpeg' | 'webp'
const MIME: Record<ImageFormat, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }
const EXT: Record<ImageFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp' }

function toCanvas(data: Uint8ClampedArray, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0)
  return c
}

/** Encodes RGBA pixels, scaled, as the format (JPEG has no alpha: drawn over `background`). */
async function encode(data: Uint8ClampedArray, w: number, h: number, format: ImageFormat, scale: number, background: string): Promise<Uint8Array> {
  const dw = Math.max(1, Math.round(w * scale)), dh = Math.max(1, Math.round(h * scale))
  if (format === 'png' && dw === w && dh === h) return encodePng(data, w, h)
  const out = document.createElement('canvas')
  out.width = dw
  out.height = dh
  const ctx = out.getContext('2d')!
  if (format === 'jpeg') {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, dw, dh)
  }
  // Pixel art stays crisp when enlarged by whole factors; anything else is smoothed.
  ctx.imageSmoothingEnabled = !(scale >= 1 && Number.isInteger(scale))
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(toCanvas(data, w, h), 0, 0, dw, dh)
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, MIME[format], 0.92))
  if (!blob) throw new Error(`encode ${format}`)
  return new Uint8Array(await blob.arrayBuffer())
}

const fileName = (path: string) => path.split(/[\\/]/).pop() ?? path

/** Design 2D › Export image: the open canvas as shown, in the chosen format and scale. */
export async function exportCanvasImage(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const open = activeCanvas()
  if (!open) return void toast.info(t('design2d.noCanvas'))
  const format = opt<ImageFormat>('exportFormat', 'png')
  const scale = Number(opt<string>('exportScale', '1')) || 1
  const ext = EXT[format] ?? 'png'
  const file = await api.fs.showSaveDialog({ title: t('design2d.exportTitle'), defaultPath: `${open.doc.name}.${ext}`, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
  if (!file) return
  const { session } = open
  try {
    await api.fs.writeFile(file, await encode(session.display, session.width, session.height, MIME[format] ? format : 'png', scale, opt('secondaryColor', '#ffffff')))
    toast.success(t('design2d.exported', { name: fileName(file) }))
  } catch (err) {
    console.error(err)
    toast.error(t('design2d.exportFailed'))
  }
}

/** A layer as a frame: its own pixels with its opacity applied. */
function layerFrame(l: Layer2D, w: number, h: number): SpriteFrame {
  const data = new Uint8ClampedArray(l.data)
  if (l.opacity < 1) for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i]! * l.opacity)
  return { name: l.name, width: w, height: h, data }
}

/** A saved canvas composited as shown (its layers decoded from the document). */
async function canvasFrame(c: Canvas2DDoc): Promise<SpriteFrame> {
  const scene = useDocumentStore.getState().history.present.scene
  const layers: Layer2D[] = []
  for (const l of c.layers) {
    const asset = scene.textures[l.texture]
    let data: Uint8ClampedArray = new Uint8ClampedArray(c.width * c.height * 4)
    if (asset) {
      const d = await decodeTexture(asset)
      if (d.width === c.width && d.height === c.height) data = d.data
    }
    layers.push({ id: l.id, name: l.name, opacity: l.opacity, visible: l.visible, blend: l.blend, data })
  }
  if (!layers.length) return { name: c.name, width: c.width, height: c.height, data: new Uint8ClampedArray(c.width * c.height * 4) }
  return { name: c.name, width: c.width, height: c.height, data: new CanvasSession(c.width, c.height, layers, 0).display }
}

/** Design 2D › Sprite sheet: PNG + JSON next to it. */
export async function exportSpriteSheet(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const source = opt<'layers' | 'canvases'>('spriteSource', 'layers')
  let frames: SpriteFrame[] = []
  let baseName = 'sprites'
  if (source === 'canvases') {
    flushPendingEdits() // the open canvas's latest strokes go to the document first
    const all = Object.values(useDocumentStore.getState().history.present.scene.canvases ?? {})
    if (!all.length) return void toast.info(t('design2d.noCanvas'))
    try {
      frames = await Promise.all(all.map(canvasFrame))
    } catch (err) {
      console.error(err)
      return void toast.error(t('design2d.loadFailed'))
    }
  } else {
    const open = activeCanvas()
    if (!open) return void toast.info(t('design2d.noCanvas'))
    baseName = open.doc.name
    frames = open.session.layers.filter((l) => l.visible).map((l) => layerFrame(l, open.session.width, open.session.height))
    if (!frames.length) return void toast.info(t('design2d.noVisibleLayers'))
  }
  const names = frameNames(frames.map((f) => f.name))
  frames = frames.map((f, i) => ({ ...f, name: names[i]! }))
  const sheet = packSpriteSheet(frames, {
    columns: Math.max(0, Math.round(opt('spriteColumns', 0))),
    padding: Math.max(0, Math.round(opt('spritePadding', 2))),
    trim: opt('spriteTrim', false),
    powerOfTwo: opt('spritePowerOfTwo', false),
  })
  if (sheet.width > 16384 || sheet.height > 16384) return void toast.error(t('design2d.sheetTooBig', { w: sheet.width, h: sheet.height }))
  const file = await api.fs.showSaveDialog({ title: t('design2d.spriteSheetTitle'), defaultPath: `${baseName} sheet.png`, filters: [{ name: 'PNG', extensions: ['png'] }], companions: ['json'] })
  if (!file) return
  const json = file.replace(/\.png$/i, '') + '.json'
  try {
    await api.fs.writeFile(file, encodePng(sheet.data, sheet.width, sheet.height))
    await api.fs.writeFile(json, new TextEncoder().encode(sheetJson(sheet, fileName(file), Math.round(opt('spriteFps', 12)) || undefined)))
    toast.success(t('design2d.spriteSheetDone', { count: frames.length, name: fileName(file), w: sheet.width, h: sheet.height }))
  } catch (err) {
    console.error(err)
    toast.error(t('design2d.exportFailed'))
  }
}
