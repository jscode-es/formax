/**
 * Animation › Import motion capture (B12.3): a BVH file (or the first animation of an FBX/glTF,
 * e.g. from Mixamo) becomes keys from the timeline start
 * (resampled to the timeline's fps; units guessed from the skeleton's height). With an armature
 * selected (and "Apply to the selected armature" on) the capture is retargeted onto it; otherwise
 * it comes in as a new armature. One undo step.
 */
import { addMocap, replaceTracks } from '@/core/commands/animation-commands'
import type { Scene } from '@/core/project/types'
import { retarget, type RigBone } from '@/geometry/rig/retarget'
import { keyOptions } from '@/lib/animation/animation-mode'
import { armatureOf } from '@/lib/rig/rig'
import { useOptionsStore } from '@/stores/options-store'
import { coreEvents } from '@/core/events/emitter'
import i18n from '@/i18n'
import { animationClipFromFile } from '@/io/importers/anim-clip'
import { bvhToClip, parseBvh, type MocapClip } from '@/io/importers/bvh'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useTimelineStore } from '@/stores/timeline-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)

export async function importMocap(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const [file] = await api.fs.showOpenDialog({ title: t('tools.importMocap'), multiple: false, filters: [{ name: t('animation.mocap.files'), extensions: ['bvh', 'fbx', 'glb', 'gltf'] }] })
  if (!file) return
  const name = file.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '')
  try {
    const bytes = await api.fs.readFile(file)
    const { start, end, fps, setRange } = useTimelineStore.getState()
    let clip: MocapClip
    let seconds: number
    if (/\.bvh$/i.test(file)) {
      const bvh = parseBvh(new TextDecoder().decode(bytes))
      clip = bvhToClip(bvh, fps)
      seconds = bvh.frameCount * bvh.frameTime
    } else {
      const anim = await animationClipFromFile(bytes, file, fps)
      clip = anim
      seconds = anim.seconds
    }
    useWorkspaceStore.getState().revealViewport()
    const doc = useDocumentStore.getState()
    const scene = doc.history.present.scene
    const onto = useOptionsStore.getState().values['animation.mocapToSelected'] !== false ? selectedArmature(scene, doc.selection.ids) : null
    if (onto) {
      const { ids, bones } = rigBones(scene, onto)
      const r = retarget(clip, bones)
      if (!r.matched) return void toast.info(t('animation.mocap.noMatch'))
      const toMap = (list: (import('@/geometry/rig/quat').Vec3[] | null)[]) =>
        new Map(list.flatMap((keys, k) => (keys ? [[ids[k]!, keys.map((value, i) => ({ frame: start + clip.frames[i]!, value }))] as const] : [])))
      doc.execute(replaceTracks(ids, { rotation: toMap(r.rotation), position: toMap(r.position) }, { ...keyOptions(), interp: 'linear' }, { name }))
      const last = start + (clip.frames[clip.frames.length - 1] ?? 0)
      if (last > end) setRange(start, last)
      return void toast.success(t('animation.mocap.retargeted', { name, matched: r.matched, seconds: seconds.toFixed(1) }))
    }
    const command = addMocap(name, clip, start)
    useDocumentStore.getState().execute(command)
    const last = start + (clip.frames[clip.frames.length - 1] ?? 0)
    if (last > end) setRange(start, last)
    coreEvents.emit('viewport:frame', { nodeIds: command.selectAfter ?? [] })
    toast.success(t('animation.mocap.done', { name, bones: clip.bones.length, frames: clip.frames.length, seconds: seconds.toFixed(1) }))
  } catch (err) {
    console.error(err)
    toast.error(t('animation.mocap.failed', { name, error: err instanceof Error ? err.message : String(err) }))
  }
}

/** An armature in the selection (itself, one of its bones or a mesh bound to it). */
function selectedArmature(scene: Scene, ids: readonly string[]): string | null {
  for (const id of ids) {
    const a = armatureOf(scene, id)
    if (a) return a
    const node = scene.nodes[id]
    if (node?.kind === 'mesh' && node.skinId) {
      const arm = scene.skins?.[node.skinId]?.armatureId
      if (arm && scene.nodes[arm]) return arm
    }
  }
  return null
}

/** Bones of an armature, parents first, at their rest pose. */
function rigBones(scene: Scene, armatureId: string): { ids: string[]; bones: RigBone[] } {
  const ids: string[] = []
  const bones: RigBone[] = []
  const walk = (id: string, parent: number) => {
    for (const c of scene.nodes[id]?.children ?? []) {
      const n = scene.nodes[c]
      if (n?.kind !== 'bone') continue
      const rest = n.rest ?? n.transform
      ids.push(c)
      bones.push({ name: n.name, parent, length: n.length, rest: { position: rest.position, rotation: rest.rotation } })
      walk(c, bones.length - 1)
    }
  }
  walk(armatureId, -1)
  return { ids, bones }
}
