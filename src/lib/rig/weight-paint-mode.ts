/**
 * Weight painting (B11.3) from the app side. Active in Rigging with the "Paint weights" tool on
 * a skinned mesh: the painted bone is the selected bone (or the last one), the mesh the one
 * bound to that bone's armature (or the selected skinned mesh). Strokes change the
 * WeightSession in place; the document gets ONE command with the new weights when leaving the
 * mode, switching mesh, saving, exporting or running an agent (ADR 0007).
 */
import { setSkinWeights } from '@/core/commands/rig-commands'
import type { Scene } from '@/core/project/types'
import type { WeightBinding, WeightBrushState } from '@/engine/viewport/weight-paint-controller'
import { WeightSession, type WeightBrush } from '@/geometry/rig/weight-paint'
import i18n from '@/i18n'
import { registerPendingFlush } from '@/lib/document/pending-edits'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useToolStore } from '@/stores/tool-store'
import { useWeightPaintStore } from '@/stores/weight-paint-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { armatureOf } from './rig'

interface Active {
  nodeId: string
  skinId: string
  /** Skin the session was built from, or the one our last commit produced. */
  skin: NonNullable<Scene['skins']>[string]
  session: WeightSession
  binding: WeightBinding
  bone: number
  dirty: boolean
}

let active: Active | null = null
/** Last painted mesh, kept while a bone of its armature is selected. */
let lastMesh: string | null = null
let warned: string | null = null
/** Set while our own commit runs, so the document change is not taken for an outside edit. */
let committing = false

const doc = () => useDocumentStore.getState()
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`rigging.${key}`] as T | undefined) ?? fallback

function skinnedMeshes(scene: Scene, armatureId: string): string[] {
  return Object.values(scene.nodes).flatMap((n) => (n.kind === 'mesh' && n.skinId && scene.skins?.[n.skinId]?.armatureId === armatureId ? [n.id] : []))
}

/** Mesh to paint and the bone (node id) to paint on it, from the selection. */
function target(): { nodeId: string; boneId: string | null } | null {
  if (useWorkspaceStore.getState().active !== 'rigging' || useToolStore.getState().active.rigging !== 'weightPaint') return null
  const scene = doc().history.present.scene
  const id = doc().selection.activeId
  const node = id ? scene.nodes[id] : undefined
  if (node?.kind === 'mesh' && node.skinId && scene.skins?.[node.skinId]) return { nodeId: node.id, boneId: null }
  if (node?.kind === 'bone' || node?.kind === 'armature') {
    const arm = armatureOf(scene, node.id)
    const meshes = arm ? skinnedMeshes(scene, arm) : []
    const mesh = lastMesh && meshes.includes(lastMesh) ? lastMesh : meshes[0]
    if (mesh) return { nodeId: mesh, boneId: node.kind === 'bone' ? node.id : null }
  }
  // Nothing suitable selected: keep painting the last mesh if it still exists.
  if (active && scene.nodes[active.nodeId]) return { nodeId: active.nodeId, boneId: null }
  return null
}

function brush(mods: { ctrl: boolean }): WeightBrushState | null {
  const mode = opt<string>('weightBrush', 'add')
  const m: WeightBrush = mods.ctrl ? 'subtract' : mode === 'subtract' || mode === 'smooth' ? mode : 'add'
  return { mode: m, radiusPx: opt('weightRadius', 40), strength: opt('weightStrength', 0.3), hardness: opt('weightHardness', 0.3) }
}

function commit(): void {
  if (!active?.dirty) return
  active.dirty = false
  committing = true
  try {
    doc().execute(setSkinWeights(active.skinId, active.session.joints, active.session.weights))
  } finally {
    committing = false
  }
  const skin = doc().history.present.scene.skins?.[active.skinId]
  if (skin) active.skin = skin
}

function publishBone(): void {
  const scene = doc().history.present.scene
  const id = active ? active.skin.bones[active.bone] : undefined
  useWeightPaintStore.setState((s) => ({ revision: s.revision + 1, changed: null, boneName: id ? (scene.nodes[id]?.name ?? null) : null }))
}

function stop(): void {
  commit()
  active = null
  useWeightPaintStore.setState({ binding: null, changed: null, boneName: null })
}

function start(nodeId: string): void {
  const scene = doc().history.present.scene
  const node = scene.nodes[nodeId]
  const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
  const skin = node?.kind === 'mesh' && node.skinId ? scene.skins?.[node.skinId] : undefined
  if (!node || node.kind !== 'mesh' || !mesh || !skin || !node.skinId || skin.joints.length !== (mesh.positions.length / 3) * 4) return
  const fallback = Int32Array.from(skin.bones.map((id) => {
    const parent = scene.nodes[id]?.parentId
    return parent ? skin.bones.indexOf(parent) : -1
  }))
  const session = new WeightSession(mesh.positions, mesh.indices, skin.joints, skin.weights, fallback)
  const binding: WeightBinding = {
    nodeId,
    session,
    bone: () => active?.bone ?? 0,
    brush,
    onStroke: () => {
      if (active) active.dirty = true
    },
    onSample: (bone) => {
      const id = active?.skin.bones[bone]
      if (id) doc().select(id) // the sync below switches the painted bone
    },
  }
  active = { nodeId, skinId: node.skinId, skin, session, binding, bone: 0, dirty: false }
  lastMesh = nodeId
  useWeightPaintStore.setState({ binding })
}

function sync(): void {
  if (committing) return
  const t = target()
  if (!t) {
    if (active) stop()
    if (useWorkspaceStore.getState().active === 'rigging' && useToolStore.getState().active.rigging === 'weightPaint' && warned !== 'noSkin') {
      warned = 'noSkin'
      toast.info(i18n.t('rig.weightPaintNeedsSkin'))
    }
    return
  }
  warned = null
  const scene = doc().history.present.scene
  const node = scene.nodes[t.nodeId]
  const skinId = node?.kind === 'mesh' ? node.skinId : undefined
  // Another mesh, or the skin was changed outside the session (undo, rebind): start again.
  if (active && (active.nodeId !== t.nodeId || active.skinId !== skinId || scene.skins?.[active.skinId] !== active.skin)) {
    if (active.nodeId !== t.nodeId) commit()
    active = null
    useWeightPaintStore.setState({ binding: null })
  }
  if (!active) start(t.nodeId)
  if (!active) return
  const bone = t.boneId ? active.skin.bones.indexOf(t.boneId) : -1
  if (bone >= 0 && bone !== active.bone) active.bone = bone
  publishBone()
}

export function weightUndo(): void {
  if (active?.session.canUndo && active.session.undo()) {
    active.dirty = true
    useWeightPaintStore.setState((s) => ({ revision: s.revision + 1, changed: null }))
    return
  }
  commit()
  doc().undo()
}

export function weightRedo(): void {
  if (active?.session.canRedo && active.session.redo()) {
    active.dirty = true
    useWeightPaintStore.setState((s) => ({ revision: s.revision + 1, changed: null }))
    return
  }
  doc().redo()
}

export function installWeightPaintMode(): () => void {
  const unsubs = [
    useWorkspaceStore.subscribe(sync),
    useToolStore.subscribe(sync),
    useDocumentStore.subscribe((s, prev) => {
      if (s.history.present !== prev.history.present || s.selection.activeId !== prev.selection.activeId) sync()
    }),
    registerPendingFlush(commit),
  ]
  sync()
  return () => {
    unsubs.forEach((u) => u())
    if (active) stop()
  }
}
