/**
 * Sculpt mode controller (B9.1, ADR 0007/0008). Active while the Sculpt workspace is open and a
 * mesh is the active object. Brush strokes change the SculptSession in place; the document gets
 * ONE command ("Sculpt") when leaving the mode, switching object, saving, exporting or running an
 * agent. Ctrl+Z inside the mode undoes strokes first, then falls back to the document history.
 */
import { toast } from '@/lib/notify/toast'
import { primaryMesh } from '@/core/project/scene-ops'
import { replaceNodeMesh } from '@/core/commands/scene-commands'
import { computeNormals, type MeshData } from '@/geometry/mesh/mesh-data'
import { brushById } from '@/geometry/sculpt/brush'
import { refineRegion } from '@/geometry/sculpt/refine'
import { ALPHA_KINDS, alphaFromRgba, proceduralAlpha, type AlphaKind, type BrushAlpha } from '@/geometry/sculpt/alpha'
import { createTexture } from '@/core/project/factory'
import { decodeTexture } from '@/lib/paint/texture-io'
import { polygroupsByAngle, polygroupsByParts, type Polygroups } from '@/geometry/sculpt/polygroups'
import { SculptSession } from '@/geometry/sculpt/session'
import type { SculptBinding, SculptBrushState } from '@/engine/viewport/viewport-engine'
import i18n from '@/i18n'
import { registerPendingFlush } from '@/lib/document/pending-edits'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useSculptStore } from '@/stores/sculpt-store'
import { setting } from '@/stores/settings-store'
import { useToolStore } from '@/stores/tool-store'
import { useWorkspaceStore } from '@/stores/workspace-store'


interface Active {
  nodeId: string
  /** Mesh the session was built from, or the last one we wrote (to tell our writes from undo/agents). */
  base: MeshData
  session: SculptSession
  binding: SculptBinding
  dirty: boolean
}

let active: Active | null = null

const doc = () => useDocumentStore.getState()
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`sculpt.${key}`] as T | undefined) ?? fallback

function meshOf(nodeId: string | null): MeshData | undefined {
  if (!nodeId) return undefined
  const scene = doc().history.present.scene
  const node = scene.nodes[nodeId]
  return node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
}

let warnedTool: string | null = null

/** Built-in alphas (made once) and the alpha loaded from an image. */
const alphaCache = new Map<AlphaKind, BrushAlpha>()
let customAlpha: BrushAlpha | null = null

function currentAlpha(): BrushAlpha | null {
  const kind = opt<string>('brushAlpha', 'none')
  if (kind === 'custom') return customAlpha
  if (!(ALPHA_KINDS as readonly string[]).includes(kind)) return null
  let a = alphaCache.get(kind as AlphaKind)
  if (!a) alphaCache.set(kind as AlphaKind, (a = proceduralAlpha(kind as AlphaKind)))
  return a
}

/** Sculpt › Load alpha: a grayscale image (white = full effect) used as the brush stamp. */
export async function loadBrushAlpha(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(i18n.t('project.desktopOnly'))
  const [path] = await api.fs.showOpenDialog({ title: i18n.t('sculpt.loadAlphaTitle'), filters: [{ name: i18n.t('material.images'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
  if (!path) return
  const name = path.split(/[\\/]/).pop() ?? 'alpha'
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
  try {
    const d = await decodeTexture(createTexture(name, mime, await api.fs.readFile(path)))
    customAlpha = alphaFromRgba(d.data, d.width, d.height)
    useOptionsStore.getState().setValue('sculpt.brushAlpha', 'custom')
    toast.success(i18n.t('sculpt.alphaLoaded', { name }))
  } catch (err) {
    console.error(err)
    toast.error(i18n.t('material.loadFailed', { name }))
  }
}

/** "#rrggbb" (sRGB, as colour pickers give it) → linear RGB 0–1 (how vertex colours are stored). */
function hexToLinear(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace('#', ''), 16) || 0
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return [lin(((n >> 16) & 255) / 255), lin(((n >> 8) & 255) / 255), lin((n & 255) / 255)]
}

function brushState(mods: { shift: boolean; ctrl: boolean }): SculptBrushState | null {
  if (!active) return null
  const tool = mods.shift ? 'smooth' : (useToolStore.getState().active.sculpt ?? 'draw')
  const brush = brushById(tool)
  if (!brush) {
    if (warnedTool !== tool) {
      warnedTool = tool
      toast.info(i18n.t('sculpt.brushPending', { name: i18n.t(`tools.${tool}`) }))
    }
    return null
  }
  active.session.symmetry = { x: opt('symmetryX', true), y: opt('symmetryY', false), z: opt('symmetryZ', false) }
  active.session.groupLock = opt('polygroupLock', false)
  return {
    brush,
    radiusPx: opt('radius', 50),
    frontFacesOnly: opt('frontFacesOnly', true),
    params: {
      strength: opt('strength', 0.5),
      hardness: 1 - opt('falloff', 0.5),
      invert: mods.ctrl,
      useMask: true,
      ...(tool === 'paint' ? { color: hexToLinear(opt('paintColor', '#c8553d')) } : {}),
      ...(currentAlpha() ? { alpha: currentAlpha()! } : {}),
    },
  }
}

/** Writes the session to the document as one undoable command. */
function commit(): void {
  if (!active?.dirty) return
  const { session, nodeId, base } = active
  const colors = session.toSourceColors()
  const groups = session.toSourcePolygroups(base.indices.length / 3)
  const { polygroups: _old, ...rest } = base
  const mesh: MeshData = { ...rest, positions: session.toSourcePositions(), normals: session.toSourceNormals(), ...(colors ? { colors } : {}), ...(groups ? { polygroups: groups } : {}) }
  active.base = mesh
  active.dirty = false
  doc().execute(replaceNodeMesh(nodeId, mesh, 'history.sculpt'))
}

function stop(): void {
  commit()
  active = null
  useSculptStore.setState({ binding: null, stats: null, triangles: 0, changed: null })
}

/** `keep`: polygroups of the previous session of the same mesh (kept when the topology matches). */
function start(nodeId: string, mesh: MeshData, keep: Polygroups | null = null): void {
  const triangles = mesh.indices.length / 3
  // Above the threshold the mesh still loads, with a warning (ADR 0011, Settings › Sculpt).
  if (triangles > setting('sculptHeavyMillions') * 1e6) toast.warning(i18n.t('sculpt.heavy', { count: triangles.toLocaleString() }))
  const session = new SculptSession(mesh.positions, mesh.indices, { undoBudgetBytes: setting('sculptUndoMb') * 1024 * 1024, ...(mesh.colors ? { colors: mesh.colors } : {}) })
  session.showPolygroups = opt('showPolygroups', true)
  // Saved with the mesh (B9.4), else the previous session's when the topology matches.
  const loaded = mesh.polygroups ? session.loadSourcePolygroups(mesh.polygroups, mesh.indices.length / 3) : false
  if (!loaded && keep && keep.ids.length === session.mesh.triangleCount) session.setPolygroups(keep)
  const binding: SculptBinding = { nodeId, session, brush: brushState }
  active = { nodeId, base: mesh, session, binding, dirty: false }
  useSculptStore.setState({ binding, triangles, stats: null, changed: null })
}

/** Starts, switches or stops the session to match the workspace, the selection and the document. */
function sync(): void {
  const inSculpt = useWorkspaceStore.getState().active === 'sculpt'
  // A group (imported / generated model) sculpts its main mesh.
  const nodeId = inSculpt ? primaryMesh(doc().history.present.scene, doc().selection.activeId) : null
  const mesh = meshOf(nodeId)
  if (!nodeId || !mesh) {
    if (active) stop()
    return
  }
  if (active && active.nodeId === nodeId) {
    // The document mesh changed without us (undo, agent, modifier applied): rebuild from it.
    if (mesh !== active.base) {
      const keep = active.session.polygroups
      active = null
      start(nodeId, mesh, keep)
    }
    return
  }
  if (active) stop()
  start(nodeId, mesh)
}

/** Called by the viewport when a stroke ends. */
export function markSculptStroke(): void {
  if (!active) return
  active.dirty = true
  if (active.session.groupsPainted) {
    // Polygroup strokes go straight to the document history (Ctrl+Z undoes them there).
    commit()
    active.session.undoStack.clear()
    return
  }
  if (opt('dyntopo', false)) refineAfterStroke()
}

let warnedUvs = false

/**
 * Dynamic detail (B9.7, "dyntopo lite"): after a stroke, the touched area is subdivided until its
 * edges are shorter than Detail size (in pixels, relative to the brush radius). The result goes to
 * the document as one step and the session restarts on the new topology (mask and colours kept;
 * UVs and polygroups are dropped there, as with any topology change).
 */
function refineAfterStroke(): void {
  if (!active) return
  const { session, nodeId, base } = active
  const radiusPx = Math.max(1, opt('radius', 50))
  const maxEdge = (session.lastRadius * Math.max(1, opt('detailSize', 12))) / radiusPx
  if (!(maxEdge > 0)) return
  const m = session.mesh
  const result = refineRegion(
    { positions: m.positions, indices: m.indices, region: session.strokeRegion, attributes: [{ data: m.mask, stride: 1 }, { data: m.colors, stride: 3 }] },
    { maxEdge, maxTriangles: setting('sculptHeavyMillions') * 1e6 },
  )
  if (!result.splits) return
  if (base.uvs && !warnedUvs) {
    warnedUvs = true
    toast.info(i18n.t('sculpt.dyntopoUvs'))
  }
  const [mask, colors] = result.attributes as [Float32Array, Float32Array]
  const mesh: MeshData = { positions: result.positions, indices: result.indices, ...(m.hasColors ? { colors } : {}) }
  const withN: MeshData = { ...mesh, normals: computeNormals(mesh) }
  // The document gets the refined mesh; `base` matches it so sync() does not rebuild again.
  // Dropping the session first: the document change below makes sync() start the new one.
  active = null
  doc().execute(replaceNodeMesh(nodeId, withN, 'history.sculpt'))
  const current = (): Active | null => active
  if (current()?.base !== withN) start(nodeId, withN)
  const next = current()
  if (!next) return
  // Carry the mask over (vertices keep their order: the refined mesh is already welded).
  const nm = next.session.mesh
  for (let i = 0; i < nm.sourceToWelded.length && i < mask.length; i++) nm.mask[nm.sourceToWelded[i]!] = mask[i]!
}

export function sculptUndo(): void {
  const verts = active?.session.undoStack.canUndo ? active.session.undo() : null
  if (verts && active) {
    active.dirty = true
    useSculptStore.setState((s) => ({ revision: s.revision + 1, changed: verts }))
    return
  }
  commit()
  doc().undo()
}

export function sculptRedo(): void {
  const verts = active?.session.redo() ?? null
  if (verts && active) {
    active.dirty = true
    useSculptStore.setState((s) => ({ revision: s.revision + 1, changed: verts }))
    return
  }
  doc().redo()
}

/** Sculpt › Mask actions (one sculpt undo step each). */
export function editSculptMask(op: 'clear' | 'invert'): void {
  if (!active) return void toast.info(i18n.t('sculpt.selectMesh'))
  const verts = active.session.editMask(op)
  useSculptStore.setState((s) => ({ revision: s.revision + 1, changed: verts }))
}

/** Sculpt › Polygroups: makes them from the current shape (by creases or by parts). */
export function makeSculptPolygroups(): void {
  if (!active) return void toast.info(i18n.t('sculpt.selectMesh'))
  const m = active.session.mesh
  const groups = opt<string>('polygroupMode', 'angle') === 'parts' ? polygroupsByParts(m) : polygroupsByAngle(m, opt('polygroupAngle', 30))
  active.session.showPolygroups = opt('showPolygroups', true)
  const verts = active.session.setPolygroups(groups)
  active.dirty = true
  useSculptStore.setState((s) => ({ revision: s.revision + 1, changed: verts }))
  toast.success(i18n.t('sculpt.polygroupsMade', { count: groups.count }))
}

export function clearSculptPolygroups(): void {
  if (!active?.session.polygroups) return
  const verts = active.session.setPolygroups(null)
  active.dirty = true
  useSculptStore.setState((s) => ({ revision: s.revision + 1, changed: verts }))
}

/** Masks everything outside the group where the last stroke started (one sculpt undo step). */
export function maskSculptPolygroup(): void {
  if (!active) return void toast.info(i18n.t('sculpt.selectMesh'))
  const { session } = active
  if (!session.polygroups) return void toast.info(i18n.t('sculpt.polygroupsNone'))
  const verts = session.lastGroup >= 0 ? session.maskOutsideGroup(session.lastGroup) : null
  if (!verts) return void toast.info(i18n.t('sculpt.polygroupsPick'))
  useSculptStore.setState((s) => ({ revision: s.revision + 1, changed: verts }))
}

/** "Show polygroups" toggled: recolour. */
function syncPolygroupView(): void {
  if (!active) return
  const show = opt('showPolygroups', true)
  if (active.session.showPolygroups === show) return
  active.session.showPolygroups = show
  if (!active.session.polygroups) return
  const n = active.session.mesh.vertexCount
  const verts = new Uint32Array(n)
  for (let i = 0; i < n; i++) verts[i] = i
  useSculptStore.setState((s) => ({ revision: s.revision + 1, changed: verts }))
}

export const isSculpting = () => active !== null

/** Wires the controller to the stores; returns the uninstaller. Mounted once by AppRoot. */
export function installSculptMode(): () => void {
  const unsubs = [
    useWorkspaceStore.subscribe(sync),
    useDocumentStore.subscribe((s, prev) => {
      if (s.history.present !== prev.history.present || s.selection.activeId !== prev.selection.activeId) sync()
    }),
    registerPendingFlush(commit),
    useOptionsStore.subscribe(syncPolygroupView),
  ]
  sync()
  return () => {
    unsubs.forEach((u) => u())
    if (active) stop()
  }
}
