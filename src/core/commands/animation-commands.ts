import { ANIM_PROPERTIES, emptyAnimation, keyFrames, moveKeys, removeKeysAt, setKey, updateKey, type AnimProperty, type Easing, type Interpolation, type Keyframe } from '../animation/animation'
import { setTransform as setTransformOp } from '../project/scene-ops'
import type { Scene, Transform } from '../project/types'
import type { Command } from './command'

export interface KeyOptions {
  interp: Interpolation
  easing: Easing
}

const anim = (scene: Scene) => scene.animation ?? emptyAnimation()

/** Keys the nodes' current transforms at `frame` (all three properties). */
export function insertKeys(nodeIds: readonly string[], frame: number, opts: KeyOptions, props: readonly AnimProperty[] = ANIM_PROPERTIES): Command {
  return {
    labelKey: 'history.insertKeyframe',
    labelParams: { frame },
    apply: (scene) => {
      let a = anim(scene)
      for (const id of nodeIds) {
        const node = scene.nodes[id]
        if (!node) continue
        for (const p of props) a = setKey(a, id, p, { frame, value: node.transform[p], ...opts })
      }
      return { ...scene, animation: a }
    },
  }
}

export function deleteKeys(nodeIds: readonly string[], frame: number): Command {
  return {
    labelKey: 'history.deleteKeyframe',
    labelParams: { frame },
    apply: (scene) => {
      let a = anim(scene)
      for (const id of nodeIds) a = removeKeysAt(a, id, frame)
      return { ...scene, animation: a }
    },
  }
}

export function moveKeysCommand(nodeIds: readonly string[], from: number, to: number, mergeKey?: string): Command {
  return {
    labelKey: 'history.moveKeyframe',
    mergeKey,
    apply: (scene) => {
      let a = anim(scene)
      for (const id of nodeIds) if (keyFrames(a, [id]).includes(from)) a = moveKeys(a, id, from, to)
      return { ...scene, animation: a }
    },
  }
}

/** Removes every key of the nodes. */
export function clearAnimation(nodeIds: readonly string[]): Command {
  return {
    labelKey: 'history.clearAnimation',
    apply: (scene) => {
      const tracks = { ...anim(scene).tracks }
      for (const id of nodeIds) delete tracks[id]
      return { ...scene, animation: { ...anim(scene), tracks } }
    },
  }
}

/**
 * Transform edit that also keys the changed properties at `frame` (auto-key, or a node that
 * is already animated: without the key, the animation would snap it back on the next frame).
 */
export function transformWithKeys(items: readonly { id: string; transform: Partial<Transform> }[], frame: number, opts: KeyOptions, mergeKey?: string): Command {
  return {
    labelKey: 'history.transform',
    mergeKey,
    apply: (scene) => {
      let s = scene
      let a = anim(scene)
      for (const { id, transform } of items) {
        s = setTransformOp(s, id, transform)
        for (const p of ANIM_PROPERTIES) {
          const v = transform[p]
          if (v) a = setKey(a, id, p, { frame, value: v, ...opts })
        }
      }
      return { ...s, animation: a }
    },
  }
}

/** Curve editor edits: values or interpolation of individual keys (one undo step per drag with `mergeKey`). */
export function editKeys(
  items: readonly { nodeId: string; prop: AnimProperty; frame: number; patch: Partial<Pick<Keyframe, 'value' | 'interp' | 'easing'>> }[],
  mergeKey?: string,
): Command {
  return {
    labelKey: 'history.editKeyframe',
    mergeKey,
    apply: (scene) => {
      let a = anim(scene)
      for (const it of items) a = updateKey(a, it.nodeId, it.prop, it.frame, it.patch)
      return { ...scene, animation: a }
    },
  }
}

/**
 * Replaces the keys of some nodes with generated ones (procedural motions, B12.3): rotation and
 * position tracks per node; nodes listed in `nodeIds` without new keys lose theirs. One step.
 */
export function replaceTracks(
  nodeIds: readonly string[],
  keys: { rotation: ReadonlyMap<string, readonly { frame: number; value: [number, number, number] }[]>; position: ReadonlyMap<string, readonly { frame: number; value: [number, number, number] }[]> },
  opts: KeyOptions,
  labelParams: Record<string, string | number> = {},
): Command {
  return {
    labelKey: 'history.motion',
    labelParams,
    apply: (scene) => {
      const tracks = { ...anim(scene).tracks }
      for (const id of nodeIds) {
        if (!scene.nodes[id]) continue
        const rot = keys.rotation.get(id)
        const pos = keys.position.get(id)
        if (!rot && !pos) {
          delete tracks[id]
          continue
        }
        const toKeys = (list: readonly { frame: number; value: [number, number, number] }[]): Keyframe[] =>
          [...list].sort((a, b) => a.frame - b.frame).map((k) => ({ frame: k.frame, value: k.value, ...opts }))
        tracks[id] = { ...(rot ? { rotation: toKeys(rot) } : {}), ...(pos ? { position: toKeys(pos) } : {}) }
      }
      return { ...scene, animation: { ...anim(scene), tracks } }
    },
  }
}
