/**
 * Animation › Generate animation (B12.3): procedural body motions for the selected humanoid
 * armature (src/geometry/rig/motions), chosen from the panel or from a short description
 * ("andar rápido 4 segundos"). Writes the bones' keys from the timeline start as one undo step.
 */
import { replaceTracks } from '@/core/commands/animation-commands'
import type { Scene } from '@/core/project/types'
import { generateMotion, MOTIONS, parseMotionPrompt, type MotionBone, type MotionKind } from '@/geometry/rig/motions'
import i18n from '@/i18n'
import { keyOptions } from '@/lib/animation/animation-mode'
import { toast } from '@/lib/notify/toast'
import { armatureOf } from '@/lib/rig/rig'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useTimelineStore } from '@/stores/timeline-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`animation.${key}`] as T | undefined) ?? fallback

/** The armature to animate: of the selection (bone, armature or skinned mesh), else the only one. */
export function targetArmature(scene: Scene, ids: readonly string[]): string | null {
  for (const id of ids) {
    const a = armatureOf(scene, id)
    if (a) return a
    const node = scene.nodes[id]
    if (node?.kind === 'mesh' && node.skinId) {
      const arm = scene.skins?.[node.skinId]?.armatureId
      if (arm && scene.nodes[arm]) return arm
    }
  }
  const all = Object.values(scene.nodes).filter((n) => n.kind === 'armature')
  return all.length === 1 ? all[0]!.id : null
}

function bonesOf(scene: Scene, armatureId: string): MotionBone[] {
  const out: MotionBone[] = []
  const walk = (id: string, parent: string | null) => {
    for (const c of scene.nodes[id]?.children ?? []) {
      const n = scene.nodes[c]
      if (n?.kind !== 'bone') continue
      const rest = n.rest ?? n.transform
      out.push({ id: c, name: n.name, parentId: parent, position: rest.position, rotation: rest.rotation, length: n.length })
      walk(c, c)
    }
  }
  walk(armatureId, null)
  return out
}

export function generateArmatureMotion(): void {
  const doc = useDocumentStore.getState()
  const scene = doc.history.present.scene
  const armatureId = targetArmature(scene, doc.selection.ids)
  if (!armatureId) return void toast.info(t('animation.motion.selectArmature'))
  const bones = bonesOf(scene, armatureId)
  const prompt = String(opt('motionPrompt', '')).trim()
  const parsed = prompt ? parseMotionPrompt(prompt) : null
  if (prompt && !parsed) return void toast.info(t('animation.motion.notUnderstood', { motions: MOTIONS.map((m) => t(`options.choices.${m}`)).join(', ') }))
  const style = opt<string>('motionStyle', 'walk')
  const kind: MotionKind = parsed?.kind ?? ((MOTIONS as readonly string[]).includes(style) ? (style as MotionKind) : 'walk')
  const { start, end, fps, setRange } = useTimelineStore.getState()
  const seconds = parsed?.seconds ?? Number(opt('durationSeconds', 2))
  const result = generateMotion(bones, { kind, start, fps, seconds, speed: (parsed?.speed ?? 1) * Number(opt('motionSpeed', 1)), amount: parsed?.amount ?? 1 })
  if (!result.rotation.size) return void toast.info(t('animation.motion.notHumanoid'))
  const label = t(`options.choices.${kind}`)
  doc.execute(replaceTracks(bones.map((b) => b.id), result, keyOptions(), { name: label }))
  if (result.end > end) setRange(start, result.end)
  toast.success(t('animation.motion.done', { name: label, frames: result.end - start }))
}
