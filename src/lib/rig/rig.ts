/**
 * Rigging actions (B11.1/B11.2) from the app side: auto-rig a humanoid fitted to the selected
 * model, add bones, mirror the left side, and which armature/bone the selection means.
 */
import { addArmature, addChildBone, addSkeleton, mirrorBones } from '@/core/commands/rig-commands'
import { meshTargets } from '@/core/project/scene-ops'
import type { Scene } from '@/core/project/types'
import { worldMatrix } from '@/core/project/world'
import { transformPositions } from '@/geometry/mesh/transform'
import { humanoidSpecs, type Box } from '@/geometry/rig/rig'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const doc = () => useDocumentStore.getState()

/** World-space bounds of the selected meshes (groups included). */
function selectionBounds(scene: Scene, ids: readonly string[]): Box | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const id of meshTargets(scene, ids)) {
    const node = scene.nodes[id]
    const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
    if (!mesh) continue
    const p = transformPositions(mesh.positions, worldMatrix(scene, id))
    for (let i = 0; i < p.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a]!, p[i + a]!)
        max[a] = Math.max(max[a]!, p[i + a]!)
      }
    }
  }
  return isFinite(min[0]) ? { min, max } : null
}

/** The armature a node belongs to (itself, or the ancestor armature of a bone). */
export function armatureOf(scene: Scene, id: string | null): string | null {
  let cur = id
  while (cur) {
    const n = scene.nodes[cur]
    if (n?.kind === 'armature') return cur
    cur = n?.parentId ?? null
  }
  return null
}

export function autoRig(): void {
  const type = (useOptionsStore.getState().values['rigging.rigType'] as string | undefined) ?? 'humanoid'
  if (type !== 'humanoid') return void toast.info(t('rig.typePending', { type: t(`options.choices.${type}`) }))
  const { history, selection } = doc()
  const scene = history.present.scene
  const box = selectionBounds(scene, selection.ids)
  if (!box) return void toast.info(t('rig.selectModel'))
  if (box.max[1] - box.min[1] < 1e-6) return void toast.info(t('rig.flatModel'))
  doc().execute(addSkeleton(t('rig.skeletonName'), humanoidSpecs(box)))
  toast.success(t('rig.autoRigDone'))
}

/** Child of the selected bone; with an armature selected, a bone at its root; otherwise a new armature. */
export function addBone(): void {
  const { history, selection } = doc()
  const scene = history.present.scene
  const active = selection.activeId ? scene.nodes[selection.activeId] : undefined
  if (active?.kind === 'bone' || active?.kind === 'armature') return void doc().execute(addChildBone(active.id, t('rig.boneName')))
  doc().execute(addArmature(t('rig.skeletonName'), t('rig.boneName')))
}

export function mirrorSelectedArmature(): void {
  const { history, selection } = doc()
  const id = armatureOf(history.present.scene, selection.activeId)
  if (!id) return void toast.info(t('rig.selectArmature'))
  const before = Object.keys(history.present.scene.nodes).length
  doc().execute(mirrorBones(id))
  const added = Object.keys(doc().history.present.scene.nodes).length - before
  toast[added ? 'success' : 'info'](added ? t('rig.mirrored', { count: added }) : t('rig.nothingToMirror'))
}
