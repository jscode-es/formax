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
import { ikChain, ikDragRotations, type IkDragState } from './ik-drag'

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
