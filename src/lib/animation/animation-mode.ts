/**
 * Connects keyframes (document) with the timeline and the viewport (B12.1):
 * the timeline shows the selection's key frames, the viewport the pose at the current
 * frame, and transform edits key themselves on animated nodes or with auto-key.
 */
import { applyIkTargets, hasIkTargets } from '@/lib/rig/ik-constraints'
import { deleteKeys, insertKeys, moveKeysCommand, transformWithKeys, type KeyOptions } from '@/core/commands/animation-commands'
import { setTransform, setTransforms } from '@/core/commands/scene-commands'
import type { Command } from '@/core/commands/command'
import { evaluateAnimation, isAnimated, keyFrames, type Easing, type Interpolation } from '@/core/animation/animation'
import type { Scene, Transform } from '@/core/project/types'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useAnimationStore } from '@/stores/animation-store'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useTimelineStore } from '@/stores/timeline-store'

const doc = () => useDocumentStore.getState()

export function keyOptions(): KeyOptions {
  const v = useOptionsStore.getState().values
  return {
    interp: ((v['animation.interpolation'] as Interpolation | undefined) ?? 'bezier'),
    easing: ((v['animation.easing'] as Easing | undefined) ?? 'auto'),
  }
}

/** Selected nodes without a selected ancestor (keys go on the top-level ones). */
function topSelection(scene: Scene): string[] {
  const ids = doc().selection.ids.filter((id) => scene.nodes[id])
  const set = new Set(ids)
  return ids.filter((id) => {
    let p = scene.nodes[id]?.parentId
    while (p) {
      if (set.has(p)) return false
      p = scene.nodes[p]?.parentId ?? null
    }
    return true
  })
}

/**
 * Command for a transform edit (gizmo, panel). Keys it at the current frame when auto-key is
 * on or the node is already animated (otherwise the animation would undo the edit on the next
 * frame); a plain transform change otherwise.
 */
export function transformCommand(items: { id: string; transform: Partial<Transform> }[], mergeKey?: string): Command {
  const scene = doc().history.present.scene
  const { autoKey, current } = useTimelineStore.getState()
  if (autoKey || items.some((i) => isAnimated(scene.animation, i.id))) return transformWithKeys(items, current, keyOptions(), mergeKey)
  if (items.length === 1) return setTransform(items[0]!.id, items[0]!.transform, mergeKey)
  return setTransforms(items, mergeKey)
}

/** K / toolbar diamond: keys the selection at the current frame, or removes its keys there. */
export function toggleKeyAtCurrent(): void {
  const scene = doc().history.present.scene
  const ids = topSelection(scene)
  if (!ids.length) return void toast.info(i18n.t('animation.selectObject'))
  const frame = useTimelineStore.getState().current
  const allKeyed = ids.every((id) => keyFrames(scene.animation, [id]).includes(frame))
  doc().execute(allKeyed ? deleteKeys(ids, frame) : insertKeys(ids, frame, keyOptions()))
}

/** Node shown in the curve editor: the active object if it is selected at top level, else the first. */
export function curveNode(): string | null {
  const scene = doc().history.present.scene
  const ids = topSelection(scene)
  const active = doc().selection.activeId
  return active && ids.includes(active) ? active : (ids[0] ?? null)
}

/** Drags a key frame of the selection on the timeline. */
export function moveSelectionKeys(from: number, to: number, mergeKey: string): void {
  const scene = doc().history.present.scene
  const ids = topSelection(scene)
  if (ids.length && from !== to) doc().execute(moveKeysCommand(ids, from, Math.max(0, Math.round(to)), mergeKey))
}

function refresh(): void {
  const { history } = doc()
  const scene = history.present.scene
  const frame = useTimelineStore.getState().current
  const animated = evaluateAnimation(scene.animation, frame)
  useAnimationStore.setState({ pose: hasIkTargets(scene) ? applyIkTargets(scene, animated) : animated })
  const keys = keyFrames(scene.animation, topSelection(scene))
  const prev = useTimelineStore.getState().keyframes
  if (keys.length !== prev.length || keys.some((k, i) => k !== prev[i])) useTimelineStore.setState({ keyframes: keys })
}

/** A project was opened or created: take its timeline settings (or the defaults). */
function applyProjectTimeline(): void {
  const t = doc().history.present.timeline
  const tl = useTimelineStore.getState()
  tl.setFps(t?.fps ?? 24)
  tl.setRange(t?.start ?? 1, t?.end ?? 250)
  tl.setCurrent(t?.start ?? 1)
}

/** Mounted once by AppRoot. */
export function installAnimation(): () => void {
  const unsubs = [
    useDocumentStore.subscribe((s, prev) => {
      if (s.history.present.id !== prev.history.present.id) applyProjectTimeline()
    }),
    useDocumentStore.subscribe((s, prev) => {
      const scene = s.history.present.scene
      const before = prev.history.present.scene
      // IK targets follow any scene change (a moved target, a moved bone).
      if (scene.animation !== before.animation || s.selection !== prev.selection || (scene !== before && (hasIkTargets(scene) || hasIkTargets(before)))) refresh()
    }),
    useTimelineStore.subscribe((s, prev) => {
      if (s.current !== prev.current) refresh()
    }),
  ]
  refresh()
  return () => unsubs.forEach((u) => u())
}
