/**
 * Texture painting controller (B8.2). Active in the Paint & materials workspace while a mesh
 * with UVs is the active object. Strokes change the PaintSession in place; the document gets
 * ONE command ("Paint") with the PNG of the channel when leaving the mode, switching object or
 * channel, saving, exporting or running an agent — the same model as sculpting (ADR 0007).
 */
import { setMaterialMaps } from '@/core/commands/scene-commands'
import { createTexture } from '@/core/project/factory'
import { primaryMesh } from '@/core/project/scene-ops'
import type { PbrMaterial } from '@/core/project/types'
import type { PaintBinding, PaintBrushState } from '@/engine/viewport/paint-controller'
import { PaintSession } from '@/geometry/paint/paint-session'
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

interface Active {
  nodeId: string
  channel: PaintChannel
  /** Material the session was built from, or the one our last commit produced. */
  material: PbrMaterial
  session: PaintSession
  binding: PaintBinding
  dirty: boolean
}

let active: Active | null = null
/** Bumped for every start, so a slow decode never installs a stale session. */
let token = 0
let warned: string | null = null

const doc = () => useDocumentStore.getState()
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`paint-materials.${key}`] as T | undefined) ?? fallback

function channel(): PaintChannel {
  const c = opt<string>('paintChannel', 'albedo')
  return (PAINT_CHANNELS as string[]).includes(c) ? (c as PaintChannel) : 'albedo'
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
  return {
    tool,
    radiusPx: opt('brushSize', 30),
    color: gray ? [v, v, v] : hexToRgb(opt('paintColor', '#8b8fff')),
    opacity: opt('opacity', 100) / 100,
    hardness: opt('brushHardness', 0.5),
  }
}

/** Writes the painted channel to the document as one undoable command. */
function commit(): void {
  if (!active?.dirty) return
  const { session, nodeId, channel: ch } = active
  const scene = doc().history.present.scene
  const node = scene.nodes[nodeId]
  if (node?.kind !== 'mesh') return
  const bytes = encodePng(session.exportRgba(4), session.width, session.height)
  const texture = createTexture(`${node.name} ${ch}.png`, 'image/png', bytes)
  active.dirty = false
  doc().execute(setMaterialMaps(nodeId, [{ slot: ch, texture }], 'history.paint', commitPatch(active.material, ch)))
  // Remember what we wrote, so the document change is not taken for an outside edit.
  const after = doc().history.present.scene
  const n = after.nodes[nodeId]
  if (n?.kind === 'mesh' && after.materials[n.materialId]) active.material = after.materials[n.materialId]!
}

function stop(): void {
  commit()
  active = null
  token++
  usePaintStore.setState({ binding: null, loading: false, changed: null })
}

async function start(nodeId: string, material: PbrMaterial, ch: PaintChannel): Promise<void> {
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
    const asset = material.maps[ch] ? scene.textures[material.maps[ch]!] : undefined
    let size = Number(opt('paintResolution', '2048'))
    let map: Uint8ClampedArray | undefined
    if (asset) {
      const decoded = await decodeTexture(asset)
      size = decoded.width
      map = decoded.width === decoded.height ? decoded.data : undefined
      if (!map) {
        // Non-square maps are resampled to a square (painting keeps one size per channel).
        const sq = await decodeSquare(asset, Math.max(decoded.width, decoded.height))
        size = sq.width
        map = sq.data
      }
    }
    if (my !== token) return
    const texels = initialTexels(material, ch, { width: size, height: size }, map)
    const session = new PaintSession({ positions: mesh.positions, uvs: mesh.uvs, indices: mesh.indices }, size, size, texels)
    const binding: PaintBinding = {
      nodeId,
      session,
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
    active = { nodeId, channel: ch, material, session, binding, dirty: false }
    usePaintStore.setState({ binding, loading: false, changed: null })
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
  if (active && active.nodeId === t.nodeId && active.channel === ch) {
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

export function paintUndo(): void {
  const rect = active?.session.canUndo ? active.session.undo() : null
  if (rect && active) {
    active.dirty = true
    usePaintStore.setState((s) => ({ revision: s.revision + 1, changed: rect }))
    return
  }
  commit()
  doc().undo()
}

export function paintRedo(): void {
  const rect = active?.session.canRedo ? active.session.redo() : null
  if (rect && active) {
    active.dirty = true
    usePaintStore.setState((s) => ({ revision: s.revision + 1, changed: rect }))
    return
  }
  doc().redo()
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
        if (active && s.values['paint-materials.paintResolution'] !== prev.values['paint-materials.paintResolution'] && active.channel === channel()) {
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
