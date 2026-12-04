/**
 * Design 2D controller (B15.1). While the Design 2D workspace is open, the active canvas is
 * edited in a CanvasSession; the document gets ONE "Edit canvas" command (layers as PNG) when
 * leaving, switching canvas, saving, exporting or running an agent — the same model as
 * sculpting and texture painting.
 */
import { createCanvas, deleteCanvas, renameCanvas, updateCanvas } from '@/core/commands/canvas-commands'
import { setMaterialMaps } from '@/core/commands/scene-commands'
import { createTexture, newId } from '@/core/project/factory'
import { primaryMesh } from '@/core/project/scene-ops'
import type { Canvas2DDoc, TextureAsset } from '@/core/project/types'
import type { Canvas2DBinding, Tool2D, Tool2DState } from '@/engine/canvas2d/canvas2d-view'
import { CanvasSession, cropRgba, type Blend2D, type Layer2D, type Rect } from '@/geometry/raster/canvas-session'
import i18n from '@/i18n'
import { registerPendingFlush } from '@/lib/document/pending-edits'
import { toast } from '@/lib/notify/toast'
import { decodeTexture, encodePng, hexToRgb, rgbToHex } from '@/lib/paint/texture-io'
import { useCanvas2DStore } from '@/stores/canvas2d-store'
import { useDialogStore } from '@/stores/dialog-store'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useToolStore } from '@/stores/tool-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

interface Active {
  doc: Canvas2DDoc
  session: CanvasSession
  binding: Canvas2DBinding
  dirty: boolean
}

let active: Active | null = null
let token = 0
const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const doc = () => useDocumentStore.getState()
const store = () => useCanvas2DStore.getState()
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`design-2d.${key}`] as T | undefined) ?? fallback
const canvases = () => doc().history.present.scene.canvases ?? {}

function toolState(mods: { ctrl: boolean; shift: boolean }): Tool2DState {
  const tool = (useToolStore.getState().active['design-2d'] ?? 'brush') as Tool2D
  const painting = tool === 'brush' || tool === 'eraser'
  return {
    tool: mods.ctrl && painting ? 'eraser' : tool,
    size: opt('brushSize', 12),
    color: hexToRgb(mods.shift ? opt('secondaryColor', '#e6e7eb') : opt('primaryColor', '#8b8fff')),
    opacity: opt('opacity', 100) / 100,
    hardness: opt('hardness', 80) / 100,
    shape: opt<'rect' | 'ellipse' | 'line'>('shapeKind', 'rect'),
    filled: opt('shapeFilled', true),
    tolerance: opt('fillTolerance', 32),
  }
}

function publish(rect: Rect | null | undefined, layersOnly = false): void {
  if (!active) return
  useCanvas2DStore.setState((s) => ({
    layers: active!.session.layers.map((l) => ({ id: l.id, name: l.name, opacity: l.opacity, visible: l.visible, blend: l.blend })),
    activeLayer: active!.session.activeId,
    ...(layersOnly ? {} : { revision: s.revision + 1, changed: rect ?? null }),
  }))
}

/** Encodes the session's layers and writes them to the document. */
function commit(): void {
  if (!active?.dirty) return
  const { session } = active
  const textures: TextureAsset[] = []
  const layers = session.layers.map((l) => {
    const tex = createTexture(`${active!.doc.name} ${l.name}.png`, 'image/png', encodePng(l.data, session.width, session.height))
    textures.push(tex)
    return { id: l.id, name: l.name, texture: tex.id, opacity: l.opacity, visible: l.visible, blend: l.blend }
  })
  const next: Canvas2DDoc = { ...active.doc, layers }
  active.dirty = false
  doc().execute(updateCanvas(next, textures))
  active.doc = doc().history.present.scene.canvases?.[next.id] ?? next
}

function stop(): void {
  commit()
  active = null
  token++
  useCanvas2DStore.setState({ binding: null, loading: false, changed: null, layers: [], activeLayer: null })
}

async function start(canvas: Canvas2DDoc): Promise<void> {
  const my = ++token
  useCanvas2DStore.setState({ loading: true })
  try {
    const scene = doc().history.present.scene
    const layers: Layer2D[] = []
    for (const l of canvas.layers) {
      const asset = scene.textures[l.texture]
      let data: Uint8ClampedArray = new Uint8ClampedArray(canvas.width * canvas.height * 4)
      if (asset) {
        const d = await decodeTexture(asset)
        if (d.width === canvas.width && d.height === canvas.height) data = d.data
      }
      layers.push({ id: l.id, name: l.name, opacity: l.opacity, visible: l.visible, blend: l.blend, data })
    }
    if (my !== token) return
    const session = new CanvasSession(canvas.width, canvas.height, layers)
    const binding: Canvas2DBinding = {
      canvasId: canvas.id,
      session,
      tool: toolState,
      onStroke: () => {
        if (active) active.dirty = true
      },
      onPick: (color) => useOptionsStore.getState().setValue('design-2d.primaryColor', rgbToHex(color)),
      onText: (x, y) => void placeText(x, y),
      onCrop: (rect) => cropCanvas(rect),
      onPending: (tool) => toast.info(t('design2d.toolPending', { name: t(`tools.${tool}`) })),
    }
    active = { doc: canvas, session, binding, dirty: false }
    useCanvas2DStore.setState({ binding, loading: false, changed: null })
    publish(null, true)
  } catch (err) {
    console.error(err)
    if (my === token) {
      useCanvas2DStore.setState({ loading: false })
      toast.error(t('design2d.loadFailed'))
    }
  }
}

/** Starts, switches or stops the session to match the workspace, the active canvas and the document. */
function sync(): void {
  const inWs = useWorkspaceStore.getState().active === 'design-2d'
  const all = canvases()
  let id = store().activeId
  if (id && !all[id]) id = null
  if (!id && inWs) id = Object.keys(all)[0] ?? null
  if (id !== store().activeId) useCanvas2DStore.setState({ activeId: id })
  const canvas = inWs && id ? all[id] : undefined
  if (!canvas) {
    if (active) stop()
    else token++
    return
  }
  if (active && active.doc.id === canvas.id) {
    // The canvas changed without us (undo/redo of a canvas command): rebuild from it.
    if (canvas !== active.doc) {
      commit()
      const now = canvases()[canvas.id]
      if (now && now !== active.doc) {
        active = null
        void start(now)
      }
    }
    return
  }
  if (active) stop()
  void start(canvas)
}

// ── Actions ───────────────────────────────────────────────────────────────
function blankLayer(w: number, h: number, fill?: [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4)
  if (fill) for (let i = 0; i < w * h; i++) data.set([fill[0], fill[1], fill[2], 255], i * 4)
  return data
}

function addCanvasDoc(name: string, w: number, h: number, layerData: Uint8ClampedArray, layerName: string): void {
  const tex = createTexture(`${name} ${layerName}.png`, 'image/png', encodePng(layerData, w, h))
  const canvas: Canvas2DDoc = { id: newId('cnv'), name, width: w, height: h, layers: [{ id: newId('lyr'), name: layerName, texture: tex.id, opacity: 1, visible: true, blend: 'normal' }] }
  commit()
  doc().execute(createCanvas(canvas, [tex]))
  useCanvas2DStore.setState({ activeId: canvas.id })
  if (useWorkspaceStore.getState().active !== 'design-2d') useWorkspaceStore.getState().setActive('design-2d')
  sync()
}

export function newCanvas(): void {
  const w = Math.min(8192, Math.max(1, Math.round(opt('canvasWidth', 1024))))
  const h = Math.min(8192, Math.max(1, Math.round(opt('canvasHeight', 1024))))
  const transparent = opt('transparentBg', true)
  const n = Object.keys(canvases()).length + 1
  addCanvasDoc(t('design2d.canvasName', { n }), w, h, blankLayer(w, h, transparent ? undefined : hexToRgb(opt('secondaryColor', '#ffffff'))), t('design2d.background'))
}

const IMAGE_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }

/** Imports an image: as a new layer of the open canvas, or as a new canvas of its size. */
export async function importImage(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const [path] = await api.fs.showOpenDialog({ title: t('design2d.importTitle'), filters: [{ name: t('material.images'), extensions: Object.keys(IMAGE_EXT) }] })
  if (!path) return
  const name = path.split(/[\\/]/).pop() ?? 'image'
  const mime = IMAGE_EXT[name.split('.').pop()?.toLowerCase() ?? '']
  if (!mime) return void toast.error(t('material.unsupported'))
  try {
    const decoded = await decodeTexture(createTexture(name, mime, await api.fs.readFile(path)))
    if (active) {
      const s = active.session
      s.addLayer(newId('lyr'), name.replace(/\.[^.]+$/, ''))
      // Fit inside the canvas, centered (no upscaling).
      const k = Math.min(1, s.width / decoded.width, s.height / decoded.height)
      const w = Math.round(decoded.width * k), h = Math.round(decoded.height * k)
      const pixels = k === 1 ? decoded.data : resample(decoded.data, decoded.width, decoded.height, w, h)
      const r = s.stamp(pixels, w, h, (s.width - w) / 2, (s.height - h) / 2)
      active.dirty = true
      publish(r)
    } else addCanvasDoc(name.replace(/\.[^.]+$/, ''), decoded.width, decoded.height, decoded.data, name.replace(/\.[^.]+$/, ''))
  } catch (err) {
    console.error(err)
    toast.error(t('material.loadFailed', { name }))
  }
}

function resample(src: Uint8ClampedArray, sw: number, sh: number, dw: number, dh: number): Uint8ClampedArray {
  const a = document.createElement('canvas')
  a.width = sw
  a.height = sh
  a.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(src), sw, sh), 0, 0)
  const b = document.createElement('canvas')
  b.width = dw
  b.height = dh
  const ctx = b.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(a, 0, 0, dw, dh)
  return ctx.getImageData(0, 0, dw, dh).data
}

/** The open canvas and its live session (Design 2D), or null. */
export function activeCanvas(): { doc: Canvas2DDoc; session: CanvasSession } | null {
  return active ? { doc: active.doc, session: active.session } : null
}

/** Puts the canvas (as shown) on the color map of the selected mesh. */
export function useCanvasAsTexture(): void {
  if (!active) return void toast.info(t('design2d.noCanvas'))
  const scene = doc().history.present.scene
  const nodeId = primaryMesh(scene, doc().selection.activeId)
  if (!nodeId) return void toast.info(t('design2d.selectMesh'))
  const texture = createTexture(`${active.doc.name}.png`, 'image/png', encodePng(active.session.display, active.session.width, active.session.height))
  doc().execute(setMaterialMaps(nodeId, [{ slot: 'albedo', texture }], 'history.material', { baseColor: '#ffffff' }))
  toast.success(t('design2d.appliedTexture', { name: scene.nodes[nodeId]?.name ?? '' }))
}

/** Crop tool: every layer cut to `rect`; the canvas takes its size (one undoable command). */
function cropCanvas(rect: { x: number; y: number; w: number; h: number }): void {
  if (!active) return
  const { session } = active
  if (rect.w === session.width && rect.h === session.height) return
  const textures: TextureAsset[] = []
  const layers = session.layers.map((l) => {
    const tex = createTexture(`${active!.doc.name} ${l.name}.png`, 'image/png', encodePng(cropRgba(l.data, session.width, rect), rect.w, rect.h))
    textures.push(tex)
    return { id: l.id, name: l.name, texture: tex.id, opacity: l.opacity, visible: l.visible, blend: l.blend }
  })
  // Pending strokes are part of the cropped pixels: no separate "Edit canvas" step.
  active.dirty = false
  doc().execute(updateCanvas({ ...active.doc, width: rect.w, height: rect.h, layers }, textures, 'history.cropCanvas'))
  toast.success(t('design2d.cropped', { w: rect.w, h: rect.h }))
}

async function placeText(x: number, y: number): Promise<void> {
  if (!active) return
  const text = await useDialogStore.getState().askPrompt({ title: t('design2d.textTitle'), placeholder: t('design2d.textPlaceholder'), confirmLabel: t('design2d.textConfirm') })
  if (!text?.trim() || !active) return
  const size = Math.max(8, opt('brushSize', 12) * 2)
  const font = `600 ${size}px system-ui, sans-serif`
  const measure = document.createElement('canvas').getContext('2d')!
  measure.font = font
  const lines = text.split('\n')
  const w = Math.ceil(Math.max(...lines.map((l) => measure.measureText(l).width))) + 4
  const h = Math.ceil(size * 1.25 * lines.length) + 4
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.font = font
  ctx.textBaseline = 'top'
  ctx.globalAlpha = opt('opacity', 100) / 100
  ctx.fillStyle = opt('primaryColor', '#8b8fff')
  lines.forEach((l, i) => ctx.fillText(l, 2, 2 + i * size * 1.25))
  const r = active.session.stamp(ctx.getImageData(0, 0, w, h).data, w, h, x, y)
  active.dirty = true
  publish(r)
}

// ── Layers / canvases ─────────────────────────────────────────────────────
function layerEdit(fn: (s: CanvasSession) => Rect | null | void): void {
  if (!active) return
  const r = fn(active.session)
  active.dirty = true
  publish(r ?? null, !r)
}

export const addLayer2D = () => layerEdit((s) => s.addLayer(newId('lyr'), t('design2d.layerName', { n: s.layers.length + 1 })))
export const removeLayer2D = (id: string) => layerEdit((s) => s.removeLayer(id))
export const moveLayer2D = (id: string, dir: 1 | -1) => layerEdit((s) => s.moveLayer(id, dir))
export const setLayer2D = (id: string, patch: { name?: string; opacity?: number; visible?: boolean; blend?: Blend2D }) => layerEdit((s) => s.setLayer(id, patch))
export function focusLayer2D(id: string): void {
  if (!active) return
  active.session.activeId = id
  publish(null, true)
}

export function openCanvas(id: string): void {
  if (store().activeId === id) return
  commit()
  useCanvas2DStore.setState({ activeId: id })
  sync()
}

export async function renameCanvasPrompt(id: string): Promise<void> {
  const c = canvases()[id]
  if (!c) return
  const name = await useDialogStore.getState().askPrompt({ title: t('design2d.rename'), initialValue: c.name, confirmLabel: t('paint.renameConfirm') })
  if (!name?.trim()) return
  commit()
  doc().execute(renameCanvas(id, name.trim()))
}

export async function deleteCanvasConfirm(id: string): Promise<void> {
  const c = canvases()[id]
  if (!c) return
  const ok = await useDialogStore.getState().askConfirm({ title: t('design2d.deleteTitle', { name: c.name }), description: t('design2d.deleteDescription'), confirmLabel: t('design2d.delete'), danger: true })
  if (!ok) return
  if (active?.doc.id === id) {
    active = null
    token++
    useCanvas2DStore.setState({ binding: null, activeId: null, layers: [], activeLayer: null })
  }
  doc().execute(deleteCanvas(id))
}

export function canvasUndo(): void {
  const r = active?.session.canUndo ? active.session.undo() : null
  if (r && active) {
    active.dirty = true
    return publish(r)
  }
  commit()
  doc().undo()
}

export function canvasRedo(): void {
  const r = active?.session.canRedo ? active.session.redo() : null
  if (r && active) {
    active.dirty = true
    return publish(r)
  }
  doc().redo()
}

/** Mounted once by AppRoot. */
export function installCanvasMode(): () => void {
  const unsubs = [
    useWorkspaceStore.subscribe(sync),
    useDocumentStore.subscribe((s, prev) => {
      if (s.history.present.scene.canvases !== prev.history.present.scene.canvases || s.history.present.id !== prev.history.present.id) sync()
    }),
    registerPendingFlush(commit),
  ]
  sync()
  return () => {
    unsubs.forEach((u) => u())
    if (active) stop()
  }
}
