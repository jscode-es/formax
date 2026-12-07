/**
 * IK dragging (B11.3) from the app side. With the IK tool in Rigging, moving a bone with the
 * gizmo does not move it: its parent bones (`ikChain` of them) turn so the bone's joint follows
 * the gizmo, like dragging a hand to place the whole arm. The chain's new rotations go to the
 * document through the same transform command as the gizmo (one undo step per drag, and keys
 * when the bones are animated or auto-key is on). The math is in ./ik-drag.
 */
import type { Transform } from '@/core/project/types'
import { transformCommand } from '@/lib/animation/animation-mode'
import { useAnimationStore } from '@/stores/animation-store'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useToolStore } from '@/stores/tool-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { addIkTarget, removeIkTargets } from '@/core/commands/rig-commands'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { applyIkTargets, ikConstrainedBones } from './ik-constraints'
import { ikChain, ikDragRotations, worldOf, type IkDragState } from './ik-drag'

const doc = () => useDocumentStore.getState()
const chainLength = () => Math.max(1, Math.round((useOptionsStore.getState().values['rigging.ikChain'] as number | undefined) ?? 2))

let drag: IkDragState | null = null

/** True when the IK tool is active and `id` is a bone with parent bones to turn. */
export function ikApplies(id: string): boolean {
  if (useWorkspaceStore.getState().active !== 'rigging' || useToolStore.getState().active.rigging !== 'ik') return false
  return ikChain(doc().history.present.scene, id, 1).length > 0
}

/**
 * Gizmo moved bone `id` to local `transform.position`: solve its chain and write the rotations.
 * Returns false when IK does not apply (the caller then moves the bone as usual).
 */
export function ikDrag(id: string, transform: Transform, dragId: string): boolean {
  if (!ikApplies(id)) return false
  const values = useOptionsStore.getState().values
  const options = {
    keepBend: (values['rigging.ikKeepBend'] as boolean | undefined) ?? true,
    maxAngle: (Math.max(0, Number(values['rigging.ikMaxAngle'] ?? 0)) * Math.PI) / 180,
  }
  const r = ikDragRotations(doc().history.present.scene, useAnimationStore.getState().pose, id, transform, dragId, chainLength(), drag, options)
  if (!r) return false
  drag = r.state
  doc().execute(transformCommand(r.chain.map((c, i) => ({ id: c, transform: { rotation: r.rotations[i]! } })), `gizmo:${dragId}`))
  return true
}

/** Rigging › Add IK target: an empty at the selected bone's joint that the joint follows from now on. */
export function addIkTargetToSelection(): void {
  const scene = doc().history.present.scene
  const id = doc().selection.activeId
  const node = id ? scene.nodes[id] : undefined
  if (!id || node?.kind !== 'bone' || !ikChain(scene, id, 1).length) return void toast.info(i18n.t('rig.ikSelectBone'))
  const m = worldOf(scene, useAnimationStore.getState().pose, id)
  doc().execute(addIkTarget(id, i18n.t('rig.ikTargetName', { name: node.name }), [m[12]!, m[13]!, m[14]!], chainLength()))
  toast.success(i18n.t('rig.ikTargetAdded'))
}

/** Rigging › Remove IK target: of the selected bones (or of the bones that follow a selected target). */
export function removeIkTargetFromSelection(): void {
  const scene = doc().history.present.scene
  const selected = new Set(doc().selection.ids)
  const bones = Object.values(scene.nodes).filter((n) => n.kind === 'bone' && n.ik && (selected.has(n.id) || selected.has(n.ik.targetId))).map((n) => n.id)
  if (!bones.length) return void toast.info(i18n.t('rig.ikNoTarget'))
  doc().execute(removeIkTargets(bones))
}

/** Rigging › Apply IK: writes the solved chain rotations into the bones (keys when animated). */
export function applyIk(): void {
  const scene = doc().history.present.scene
  const constrained = ikConstrainedBones(scene)
  if (!constrained.length) return void toast.info(i18n.t('rig.ikNoTarget'))
  const solved = applyIkTargets(scene, useAnimationStore.getState().pose)
  const ids = [...new Set(constrained.flatMap((id) => {
    const n = scene.nodes[id]!
    return n.kind === 'bone' && n.ik ? ikChain(scene, id, n.ik.chain) : []
  }))]
  const items = ids.flatMap((id) => {
    const r = solved.get(id)?.rotation
    return r ? [{ id, transform: { rotation: r } }] : []
  })
  if (items.length) doc().execute(transformCommand(items))
}
