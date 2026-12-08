/**
 * Rigging actions (B11.1/B11.2) from the app side: auto-rig a humanoid fitted to the selected
 * model, add bones, mirror the left side, and which armature/bone the selection means.
 */
import { addArmature, addChildBone, addSkeleton, bindSkin, mirrorBones, resetPose, unbindSkin } from '@/core/commands/rig-commands'
import { newId } from '@/core/project/factory'
import { computeSkinWeights } from '@/geometry/rig/weights'
import { meshTargets } from '@/core/project/scene-ops'
import type { Scene } from '@/core/project/types'
import { worldMatrix } from '@/core/project/world'
import { invert, transformPositions } from '@/geometry/mesh/transform'
import { fitHumanoid } from '@/geometry/rig/fit'
import { humanoidFacing, toFacingFrame } from '@/geometry/rig/orient'
import { fitQuadruped } from '@/geometry/rig/quadruped'
import { BONE_NAMINGS, boneSide, renameBones, type BoneNaming } from '@/geometry/rig/naming'
import type { Box } from '@/geometry/rig/rig'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const doc = () => useDocumentStore.getState()

/** World-space vertices and bounds of the selected meshes (groups included). */
function selectionGeometry(scene: Scene, ids: readonly string[]): { box: Box; positions: Float32Array } | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  const parts: Float32Array[] = []
  for (const id of meshTargets(scene, ids)) {
    const node = scene.nodes[id]
    const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
    if (!mesh) continue
    const p = transformPositions(mesh.positions, worldMatrix(scene, id))
    parts.push(p)
    for (let i = 0; i < p.length; i += 3) {
      for (let a = 0; a < 3; a++) {
        min[a] = Math.min(min[a]!, p[i + a]!)
        max[a] = Math.max(max[a]!, p[i + a]!)
      }
    }
  }
  if (!isFinite(min[0])) return null
  const positions = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    positions.set(p, o)
    o += p.length
  }
  return { box: { min, max }, positions }
}

function boundsOf(p: Float32Array): Box {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, p[i + a]!)
      max[a] = Math.max(max[a]!, p[i + a]!)
    }
  }
  return { min, max }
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
  const values = useOptionsStore.getState().values
  const type = (values['rigging.rigType'] as string | undefined) ?? 'humanoid'
  if (type !== 'humanoid' && type !== 'quadruped') return void toast.info(t('rig.typePending', { type: t(`options.choices.${type}`) }))
  const { history, selection } = doc()
  const scene = history.present.scene
  const geo = selectionGeometry(scene, selection.ids)
  if (!geo) return void toast.info(t('rig.selectModel'))
  const { box, positions } = geo
  if (box.max[1] - box.min[1] < 1e-6) return void toast.info(t('rig.flatModel'))
  // The template is fitted to the mesh's cross-sections (joints in the middle of the limbs).
  const fingers = (values['rigging.fingerBones'] as boolean | undefined) ?? true
  const naming = values['rigging.boneNaming'] as BoneNaming | undefined
  const scheme: BoneNaming = naming && BONE_NAMINGS.includes(naming) ? naming : 'formax'
  // Quadrupeds keep their own names (engines have no standard quadruped rig to match).
  if (type === 'quadruped') {
    doc().execute(addSkeleton(t('rig.skeletonName'), fitQuadruped(positions, box)))
    return void toast.success(t('rig.autoRigDoneQuadruped'))
  }
  // Generated characters often come in sideways or back to the camera: fit the skeleton in the
  // character's own frame (facing +Z) and turn the armature to match, so the mesh is untouched.
  const facing = humanoidFacing(positions, box)
  if (Math.abs(facing.yaw) < 1e-6) {
    doc().execute(addSkeleton(t('rig.skeletonName'), renameBones(fitHumanoid(positions, box, { fingers }), scheme)))
  } else {
    const pivot: [number, number, number] = [(box.min[0] + box.max[0]) / 2, 0, (box.min[2] + box.max[2]) / 2]
    const local = toFacingFrame(positions, pivot, facing.yaw)
    const specs = renameBones(fitHumanoid(local, boundsOf(local), { fingers }), scheme)
    doc().execute(addSkeleton(t('rig.skeletonName'), specs, { position: pivot, rotation: [0, facing.yaw, 0] }))
  }
  if (Math.abs(facing.yaw) < 1e-6) return void toast.success(t('rig.autoRigDone'))
  const turn = Math.round((facing.yaw * 180) / Math.PI)
  toast.success(t(facing.sure ? 'rig.autoRigTurned' : 'rig.autoRigTurnedUnsure', { degrees: turn }))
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

/** Bones of an armature in hierarchy order. */
function armatureBones(scene: Scene, armatureId: string): string[] {
  const out: string[] = []
  const walk = (id: string) => {
    for (const c of scene.nodes[id]?.children ?? []) {
      if (scene.nodes[c]?.kind === 'bone') {
        out.push(c)
        walk(c)
      }
    }
  }
  walk(armatureId)
  return out
}

/**
 * Binds the selected meshes to an armature with automatic weights: the selected armature (or
 * the armature of a selected bone), else the only armature in the scene.
 */
export function bindSelection(): void {
  const { history, selection } = doc()
  const scene = history.present.scene
  let armatureId: string | null = null
  for (const id of selection.ids) armatureId ??= armatureOf(scene, id)
  if (!armatureId) {
    const all = Object.values(scene.nodes).filter((n) => n.kind === 'armature')
    if (all.length === 1) armatureId = all[0]!.id
  }
  if (!armatureId) return void toast.info(t('rig.bindNeedsArmature'))
  const meshes = meshTargets(scene, selection.ids.filter((id) => !armatureOf(scene, id)))
  if (!meshes.length) return void toast.info(t('rig.bindNeedsMesh'))
  const boneIds = armatureBones(scene, armatureId)
  if (!boneIds.length) return void toast.info(t('rig.noBones'))
  const bones = boneIds.map((id) => {
    const m = worldMatrix(scene, id)
    const b = scene.nodes[id] as { length: number; name: string }
    return { m, side: boneSide(b.name), head: [m[12]!, m[13]!, m[14]!] as [number, number, number], tail: [m[12]! + m[4]! * b.length, m[13]! + m[5]! * b.length, m[14]! + m[6]! * b.length] as [number, number, number] }
  })
  const inverseBind = new Float32Array(bones.length * 16)
  bones.forEach((b, i) => inverseBind.set(invert(b.m)!, i * 16))
  const smooth = Math.round(((useOptionsStore.getState().values['rigging.weightSmooth'] as number | undefined) ?? 0.3) * 10)
  let bound = 0
  for (const meshId of meshes) {
    const node = scene.nodes[meshId]
    const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
    if (!node || node.kind !== 'mesh' || !mesh) continue
    if (node.modifiers?.some((m) => m.enabled)) toast.info(t('rig.modifiersIgnored', { name: node.name }))
    const world = worldMatrix(scene, meshId)
    const { joints, weights } = computeSkinWeights(transformPositions(mesh.positions, world), mesh.indices, bones, { smoothPasses: smooth })
    doc().execute(bindSkin(meshId, { armatureId, bones: boneIds, inverseBind, bindMatrix: Float32Array.from(world), joints, weights }, newId('skin')))
    bound++
  }
  if (bound) toast.success(t('rig.bound', { count: bound }))
}

export function unbindSelection(): void {
  const { history, selection } = doc()
  const ids = meshTargets(history.present.scene, selection.ids).filter((id) => {
    const n = history.present.scene.nodes[id]
    return n?.kind === 'mesh' && n.skinId
  })
  if (!ids.length) return void toast.info(t('rig.nothingBound'))
  doc().execute(unbindSkin(ids))
}

export function resetSelectedPose(): void {
  const { history, selection } = doc()
  const id = armatureOf(history.present.scene, selection.activeId)
  if (!id) return void toast.info(t('rig.selectArmature'))
  doc().execute(resetPose(id))
}
