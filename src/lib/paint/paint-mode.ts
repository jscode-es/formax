/**
 * Texture painting controller (B8.2). Active in the Paint & materials workspace while a mesh
 * with UVs is the active object. Strokes change the PaintSession in place; the document gets
 * ONE command ("Paint") with the PNG of the channel when leaving the mode, switching object or
 * channel, saving, exporting or running an agent — the same model as sculpting (ADR 0007).
 */
import { setMaterialMaps } from '@/core/commands/scene-commands'
import { createTexture, newId } from '@/core/project/factory'
import { primaryMesh } from '@/core/project/scene-ops'
import type { PaintLayerDoc, PbrMaterial, TextureAsset } from '@/core/project/types'
import type { PaintBinding, PaintBrushState } from '@/engine/viewport/paint-controller'
import { BASE_LAYER, LayerStack, type BlendMode, type LayerInit, type PaintFocus } from '@/geometry/paint/layer-stack'
import { MaterialTarget } from '@/geometry/paint/material-target'
import { PaintSession, type DirtyRect } from '@/geometry/paint/paint-session'
import { curvatureMask, vertexCurvature } from '@/geometry/analysis/curvature'
import { brushDynamics } from './brushes'
import { brushTexture } from './fills'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import i18n from '@/i18n'
import { registerPendingFlush } from '@/lib/document/pending-edits'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { usePaintStore } from '@/stores/paint-store'
import { useToolStore } from '@/stores/tool-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { commitPatch, initialTexels, PAINT_CHANNELS, type PaintChannel } from './paint-base'
import { decodeTexture, encodePng, hexToRgb, rgbToHex } from './texture-io'

/** Channels painted along with the colour in "Whole material" mode (B8.5). */
const COMPANION_CHANNELS: PaintChannel[] = ['roughness', 'metallic']

interface Active {
  nodeId: string
  /** The channel the layer stack paints ('albedo' in whole-material mode). */
  channel: PaintChannel
  /** Whole-material mode: the companions painted with the same strokes, and the target that drives both. */
  whole: { target: MaterialTarget; companions: { channel: PaintChannel; session: PaintSession }[] } | null
  /** Material the session was built from, or the one our last commit produced. */
  material: PbrMaterial
  session: LayerStack
  binding: PaintBinding
  dirty: boolean
}

let active: Active | null = null
/** Bumped for every start, so a slow decode never installs a stale session. */
let token = 0
let warned: string | null = null

const doc = () => useDocumentStore.getState()
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`paint-materials.${key}`] as T | undefined) ?? fallback

type PaintModeChannel = PaintChannel | 'material'

function channel(): PaintModeChannel {
  const c = opt<string>('paintChannel', 'albedo')
  return c === 'material' || (PAINT_CHANNELS as string[]).includes(c) ? (c as PaintModeChannel) : 'albedo'
}

const modeOf = (a: Active): PaintModeChannel => (a.whole ? 'material' : a.channel)

/** Grey value a companion channel is painted with (Whole material: its own slider). */
function companionColor(ch: PaintChannel): [number, number, number] {
  const v = Math.round(opt(ch === 'roughness' ? 'paintRoughness' : 'paintMetallic', ch === 'roughness' ? 0.5 : 0) * 255)
  return [v, v, v]
}

function target(): { nodeId: string; material: PbrMaterial } | null {
  if (useWorkspaceStore.getState().active !== 'paint-materials') return null
  const scene = doc().history.present.scene
  const nodeId = primaryMesh(scene, doc().selection.activeId)
  const node = nodeId ? scene.nodes[nodeId] : undefined
  if (!nodeId || node?.kind !== 'mesh') return null
  const material = scene.materials[node.materialId]
  return material ? { nodeId, material } : null
}

function brush(mods: { shift: boolean; ctrl: boolean }): PaintBrushState | null {
  if (!active) return null
  const tool = mods.ctrl ? 'eraser' : (useToolStore.getState().active['paint-materials'] ?? 'brush')
  if (tool !== 'brush' && tool !== 'eraser' && tool !== 'fill' && tool !== 'picker') {
    if (warned !== tool) {
      warned = tool
      toast.info(i18n.t('paint.toolPending', { name: i18n.t(`tools.${tool}`) }))
    }
    return null
  }
  const gray = active.channel === 'roughness' || active.channel === 'metallic'
  const v = Math.round(opt('paintValue', 0.5) * 255)
  // On a mask the brush hides (black); the eraser shows again (back to white).
  const onMask = active.session.focus.target === 'mask'
  const color: [number, number, number] = onMask ? [0, 0, 0] : gray ? [v, v, v] : hexToRgb(opt('paintColor', '#8b8fff'))
  const scene = doc().history.present.scene
  const node = scene.nodes[active.nodeId]
  const positions = node?.kind === 'mesh' ? (scene.meshes[node.meshId]?.positions ?? null) : null
  return {
    tool,
    radiusPx: opt('brushSize', 30),
    color,
    // Masks are painted in black and white: the texture is for colour and material channels.
    // Grey channels (roughness, metallic) go from 0 to the chosen value.
    texture: onMask ? null : brushTexture(positions, { primary: color, ...(gray ? { secondary: [0, 0, 0] as [number, number, number] } : {}) }),
    opacity: opt('opacity', 100) / 100,
    hardness: opt('brushHardness', 0.5),
    mask: paintMask(),
    ...brushDynamics(),
  }
}

/** Curvature of the painted mesh, computed once per mesh. */
let curvatureCache: { mesh: MeshData; curvature: Float32Array } | null = null
let maskCache: { curvature: Float32Array; mode: string; sharpness: number; mask: Float32Array } | null = null

/** Paint › Mask: only on edges (convex) or in cavities (concave), from the mesh curvature. */
function paintMask(): Float32Array | null {
  const mode = opt<string>('paintMask', 'none')
  if ((mode !== 'convex' && mode !== 'concave') || !active) return null
  const scene = doc().history.present.scene
  const node = scene.nodes[active.nodeId]
  const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
  if (!mesh) return null
  if (curvatureCache?.mesh !== mesh) curvatureCache = { mesh, curvature: vertexCurvature(mesh) }
  const sharpness = opt('paintMaskSharpness', 1)
  const c = curvatureCache.curvature
  if (maskCache?.curvature !== c || maskCache.mode !== mode || maskCache.sharpness !== sharpness) maskCache = { curvature: c, mode, sharpness, mask: curvatureMask(c, mode, sharpness) }
  return maskCache.mask
}

/** Writes the painted channel (and its layers) to the document as one undoable command. */
function commit(): void {
  if (!active?.dirty) return
  // execute() below notifies the stores synchronously, which can re-enter stop() and clear
  // `active`: work on this session's own reference from here on.
  const current = active
  const { session, nodeId, channel: ch } = current
  const scene = doc().history.present.scene
  const node = scene.nodes[nodeId]
  if (node?.kind !== 'mesh') return
  const { width: w, height: h } = session
  const out = session.export(4)
  const png = (data: Uint8ClampedArray, suffix: string) => createTexture(`${node.name} ${ch}${suffix}.png`, 'image/png', encodePng(data, w, h))
  const flat = png(out.flat, '')
  const layers: { slot: PaintChannel; set: { base: string; layers: PaintLayerDoc[] }; extraTextures: TextureAsset[] }[] = []
  if (out.layers.length) {
    const extra: TextureAsset[] = []
    const base = png(out.base, ' base')
    extra.push(base)
    const docs: PaintLayerDoc[] = out.layers.map((l) => {
      const tex = png(l.texels, ` ${l.info.name}`)
      extra.push(tex)
      const mask = l.mask ? png(l.mask, ` ${l.info.name} mask`) : null
      if (mask) extra.push(mask)
      return { id: l.info.id, name: l.info.name, texture: tex.id, ...(mask ? { mask: mask.id } : {}), opacity: l.info.opacity, visible: l.info.visible, blend: l.info.blend }
    })
    layers.push({ slot: ch, set: { base: base.id, layers: docs }, extraTextures: extra })
  }
  const maps = [{ slot: ch, texture: flat }]
  let patch = commitPatch(current.material, ch)
  for (const c of current.whole?.companions ?? []) {
    maps.push({ slot: c.channel, texture: createTexture(`${node.name} ${c.channel}.png`, 'image/png', encodePng(c.session.exportRgba(4), w, h)) })
    patch = { ...patch, ...commitPatch(current.material, c.channel) }
  }
  current.dirty = false
  doc().execute(setMaterialMaps(nodeId, maps, 'history.paint', patch, layers))
  // Remember what we wrote, so the document change is not taken for an outside edit.
  const after = doc().history.present.scene
  const n = after.nodes[nodeId]
  if (n?.kind === 'mesh' && after.materials[n.materialId]) current.material = after.materials[n.materialId]!
}

function stop(): void {
  commit()
  active = null
  token++
  usePaintStore.setState({ binding: null, loading: false, changed: null, layers: [], focus: { layer: BASE_LAYER, target: 'content' } })
}

async function start(nodeId: string, material: PbrMaterial, mode: PaintModeChannel): Promise<void> {
  const ch: PaintChannel = mode === 'material' ? 'albedo' : mode
  const my = ++token
  const scene = doc().history.present.scene
  const node = scene.nodes[nodeId]
  const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
  if (!node || node.kind !== 'mesh' || !mesh) return
  if (!mesh.uvs) {
    if (warned !== `uv:${nodeId}`) {
      warned = `uv:${nodeId}`
      toast.info(i18n.t('paint.needsUvs', { name: node.name }))
    }
    return
  }
  if (node.modifiers?.length && warned !== `mod:${nodeId}`) {
    warned = `mod:${nodeId}`
    toast.info(i18n.t('paint.modifiers'))
  }
  usePaintStore.setState({ loading: true })
  try {
    const set = material.paintLayers?.[ch]
    const baseAsset = set ? scene.textures[set.base] : material.maps[ch] ? scene.textures[material.maps[ch]!] : undefined
    let size = Number(opt('paintResolution', '2048'))
    let map: Uint8ClampedArray | undefined
    if (baseAsset) {
      const decoded = await decodeTexture(baseAsset)
      size = Math.min(4096, Math.max(decoded.width, decoded.height))
      // Painting keeps one square size per channel: non-square maps are resampled.
      map = decoded.width === size && decoded.height === size ? decoded.data : (await decodeSquare(baseAsset, size)).data
    }
    // Saved layers: the base already includes the material factor (it was written with it neutral).
    const layerInits: LayerInit[] = []
    for (const l of set?.layers ?? []) {
      const tex = scene.textures[l.texture]
      const mask = l.mask ? scene.textures[l.mask] : undefined
      layerInits.push({
        id: l.id,
        name: l.name,
        opacity: l.opacity,
        visible: l.visible,
        blend: l.blend,
        ...(tex ? { texels: (await decodeSquare(tex, size)).data } : {}),
        ...(mask ? { mask: (await decodeSquare(mask, size)).data } : {}),
      })
    }
    // Whole material: the companion channels at the same size, from their maps or their values.
    const companions: { channel: PaintChannel; session: PaintSession }[] = []
    const paintMesh = { positions: mesh.positions, uvs: mesh.uvs, indices: mesh.indices }
    if (mode === 'material') {
      for (const c of COMPANION_CHANNELS) {
        const asset = material.maps[c] ? scene.textures[material.maps[c]!] : undefined
        const cmap = asset ? (await decodeSquare(asset, size)).data : undefined
        companions.push({ channel: c, session: new PaintSession(paintMesh, size, size, initialTexels(material, c, { width: size, height: size }, cmap)) })
      }
    }
    if (my !== token) return
    const texels = initialTexels(material, ch, { width: size, height: size }, map)
    const session = new LayerStack(paintMesh, size, size, texels, layerInits)
    const whole = mode === 'material'
      ? {
          // Masks of the colour layers are not material channels: companions only follow content strokes.
          target: new MaterialTarget(session, companions.map((c) => ({ target: c.session, color: () => companionColor(c.channel) })), () => session.focus.target !== 'mask'),
          companions,
        }
      : null
    const binding: PaintBinding = {
      nodeId,
      session: whole?.target ?? session,
      channel: ch,
      brush,
      onStroke: () => {
        if (active) active.dirty = true
      },
      onPick: (color) => {
        const set = useOptionsStore.getState().setValue
        if (ch === 'roughness' || ch === 'metallic') set('paint-materials.paintValue', Math.round((color[0] / 255) * 100) / 100)
        else set('paint-materials.paintColor', rgbToHex(color))
        useToolStore.getState().setTool('paint-materials', 'brush')
      },
    }
    active = { nodeId, channel: ch, whole, material, session, binding, dirty: false }
    usePaintStore.setState({ binding, loading: false, changed: null, layers: session.info(), focus: session.focus })
  } catch (err) {
    console.error(err)
    if (my === token) {
      usePaintStore.setState({ loading: false })
      toast.error(i18n.t('paint.loadFailed'))
    }
  }
}

async function decodeSquare(asset: Parameters<typeof decodeTexture>[0], size: number) {
  const bitmap = await createImageBitmap(new Blob([asset.data.slice()], { type: asset.mime }), { imageOrientation: 'none', premultiplyAlpha: 'none' })
  const s = Math.min(4096, size)
  const canvas = new OffscreenCanvas(s, s)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0, s, s)
  bitmap.close()
  return { data: ctx.getImageData(0, 0, s, s).data, width: s }
}

/** Starts, switches or stops the session to match the workspace, the selection, the channel and the document. */
function sync(): void {
  const t = target()
  const ch = channel()
  if (!t) {
    if (active) stop()
    else token++ // cancel a pending decode
    return
  }
  if (active && active.nodeId === t.nodeId && modeOf(active) === ch) {
    // The material changed without us (undo, material editor, agent): rebuild from it.
    if (t.material !== active.material) {
      commit()
      const now = target()
      if (now && now.material !== active.material) {
        active = null
        void start(now.nodeId, now.material, ch)
      }
    }
    return
  }
  if (active) stop()
  void start(t.nodeId, t.material, ch)
}

/** What strokes are undone on: the whole-material target (every channel a stroke touched) or the layer stack. */
const undoTarget = () => active?.whole?.target ?? active?.session

export function paintUndo(): void {
  const u = undoTarget()
  const rect = u?.canUndo ? u.undo() : null
  if (rect && active) {
    active.dirty = true
    usePaintStore.setState((s) => ({ revision: s.revision + 1, changed: rect }))
    return
  }
  commit()
  doc().undo()
}

export function paintRedo(): void {
  const u = undoTarget()
  const rect = u?.canRedo ? u.redo() : null
  if (rect && active) {
    active.dirty = true
    usePaintStore.setState((s) => ({ revision: s.revision + 1, changed: rect }))
    return
  }
  doc().redo()
}

/** After a layer edit: refresh the UI list and upload what changed. */
function layersChanged(rect: DirtyRect | null): void {
  if (!active) return
  active.dirty = true
  usePaintStore.setState((s) => ({
    layers: active!.session.info(),
    focus: active!.session.focus,
    ...(rect ? { revision: s.revision + 1, changed: rect } : {}),
  }))
}

const layerName = () => i18n.t('paint.layerName', { n: (active?.session.layers.length ?? 0) + 1 })

export function addPaintLayer(): void {
  if (!active) return void toast.info(i18n.t('paint.notPainting'))
  active.session.addLayer(newId('lyr'), layerName())
  layersChanged(null)
}

export function removePaintLayer(id: string): void {
  if (active) layersChanged(active.session.removeLayer(id))
}

export function movePaintLayer(id: string, dir: 1 | -1): void {
  if (active) layersChanged(active.session.moveLayer(id, dir))
}

export function setPaintLayer(id: string, patch: { name?: string; opacity?: number; visible?: boolean; blend?: BlendMode }): void {
  if (active) layersChanged(active.session.setLayer(id, patch))
}

export function addPaintMask(id: string): void {
  if (!active) return
  active.session.addMask(id)
  layersChanged(null)
}

export function removePaintMask(id: string): void {
  if (active) layersChanged(active.session.removeMask(id))
}

export function focusPaint(focus: PaintFocus): void {
  if (!active) return
  active.session.setFocus(focus)
  usePaintStore.setState({ focus: active.session.focus })
}

export const isPainting = () => active !== null

/** Wires the controller to the stores; returns the uninstaller. Mounted once by AppRoot. */
export function installPaintMode(): () => void {
  const unsubs = [
    useWorkspaceStore.subscribe(sync),
    useDocumentStore.subscribe((s, prev) => {
      if (s.history.present !== prev.history.present || s.selection.activeId !== prev.selection.activeId) sync()
    }),
    useOptionsStore.subscribe((s, prev) => {
      const keys = ['paint-materials.paintChannel', 'paint-materials.paintResolution']
      if (keys.some((k) => s.values[k] !== prev.values[k])) {
        if (active && s.values['paint-materials.paintResolution'] !== prev.values['paint-materials.paintResolution'] && modeOf(active) === channel()) {
          // New resolution for a channel without a map yet: restart (keeps what was painted only if committed).
          stop()
        }
        sync()
      }
    }),
    registerPendingFlush(commit),
  ]
  sync()
  return () => {
    unsubs.forEach((u) => u())
    if (active) stop()
  }
}
