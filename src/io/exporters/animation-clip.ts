import * as THREE from 'three'
import { ANIM_PROPERTIES, evaluateNode, keyFrames } from '@/core/animation/animation'
import type { Scene } from '@/core/project/types'

export interface ClipTiming {
  fps: number
  /** Frame that becomes time 0. */
  start: number
}

/**
 * The document's keyframes as one glTF-ready AnimationClip. glTF only knows linear, step and
 * cubic-spline curves, so every animated node is sampled once per frame between its first and
 * last key (linear in between): bezier tangents and easing survive exactly at the frame rate.
 * Rotations become quaternion tracks.
 */
export function buildAnimationClip(scene: Scene, objectFor: (id: string) => THREE.Object3D | undefined, timing: ClipTiming, name = 'Animation'): THREE.AnimationClip | null {
  const anim = scene.animation
  if (!anim) return null
  const fps = Math.max(1, timing.fps)
  const tracks: THREE.KeyframeTrack[] = []
  const euler = new THREE.Euler()
  const quat = new THREE.Quaternion()
  for (const id of Object.keys(anim.tracks)) {
    const object = objectFor(id)
    const node = scene.nodes[id]
    if (!object || !node) continue
    const frames = keyFrames(anim, [id])
    if (!frames.length) continue
    const first = frames[0]!, last = frames[frames.length - 1]!
    const count = last - first + 1
    const times = new Float32Array(count)
    for (let i = 0; i < count; i++) times[i] = (first + i - timing.start) / fps
    const animated = new Set(ANIM_PROPERTIES.filter((p) => (anim.tracks[id]?.[p]?.length ?? 0) > 0))
    const pos = new Float32Array(count * 3)
    const scl = new Float32Array(count * 3)
    const rot = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) {
      const v = evaluateNode(anim, id, first + i)
      const p = v.position ?? node.transform.position
      const s = v.scale ?? node.transform.scale
      const r = v.rotation ?? node.transform.rotation
      pos.set(p, i * 3)
      scl.set(s, i * 3)
      quat.setFromEuler(euler.set(r[0], r[1], r[2], object.rotation.order))
      rot.set([quat.x, quat.y, quat.z, quat.w], i * 4)
    }
    // Track names use the object's uuid: unique even when names repeat.
    if (animated.has('position')) tracks.push(new THREE.VectorKeyframeTrack(`${object.uuid}.position`, times, pos))
    if (animated.has('rotation')) tracks.push(new THREE.QuaternionKeyframeTrack(`${object.uuid}.quaternion`, times, rot))
    if (animated.has('scale')) tracks.push(new THREE.VectorKeyframeTrack(`${object.uuid}.scale`, times, scl))
  }
  return tracks.length ? new THREE.AnimationClip(name, -1, tracks) : null
}
