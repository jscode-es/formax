/**
 * Keyframe animation of node transforms (B12.1/B12.2). Pure and immutable, like the rest of
 * src/core: every edit returns a new AnimationData.
 *
 * Each node has up to three tracks (position, rotation, scale) of vector keyframes. Between
 * two keys the left key's interpolation decides the shape:
 *   constant — hold the left value
 *   linear   — straight line
 *   bezier   — cubic Hermite with automatic tangents (Catmull-Rom, clamped at extremes so
 *              the curve never overshoots a key, like Blender's "auto clamped")
 * and its easing remaps time (ease in / out / in-out); 'auto' leaves bezier as is.
 */
import { pruneClips } from './clips'

export type Vec3 = [number, number, number]
export type AnimProperty = 'position' | 'rotation' | 'scale'
export const ANIM_PROPERTIES: AnimProperty[] = ['position', 'rotation', 'scale']
export type Interpolation = 'bezier' | 'linear' | 'constant'
export type Easing = 'auto' | 'easeIn' | 'easeOut' | 'easeInOut'

export interface Keyframe {
  frame: number
  value: Vec3
  interp: Interpolation
  easing: Easing
}

export type NodeTracks = Partial<Record<AnimProperty, readonly Keyframe[]>>

export interface AnimationData {
  /** Per node id; tracks are sorted by frame with unique frames. These are the active clip's. */
  tracks: Readonly<Record<string, NodeTracks>>
  /** Active clip (ADR 0017); absent in files from before clips (= FIRST_CLIP_ID). */
  clipId?: string
  clipName?: string
  /** The other clips, waiting while another one is active. */
  clips?: readonly import('./clips').StoredClip[]
}

export const emptyAnimation = (): AnimationData => ({ tracks: {} })

export function isAnimated(anim: AnimationData | undefined, nodeId: string): boolean {
  const t = anim?.tracks[nodeId]
  return !!t && ANIM_PROPERTIES.some((p) => (t[p]?.length ?? 0) > 0)
}

/** Sorted unique frames holding any key of the node (or of several nodes). */
export function keyFrames(anim: AnimationData | undefined, nodeIds: readonly string[]): number[] {
  const set = new Set<number>()
  for (const id of nodeIds) {
    const t = anim?.tracks[id]
    if (!t) continue
    for (const p of ANIM_PROPERTIES) for (const k of t[p] ?? []) set.add(k.frame)
  }
  return [...set].sort((a, b) => a - b)
}

/** Inserts or replaces the key at `key.frame`. */
export function setKey(anim: AnimationData, nodeId: string, prop: AnimProperty, key: Keyframe): AnimationData {
  const tracks = anim.tracks[nodeId] ?? {}
  const list = (tracks[prop] ?? []).filter((k) => k.frame !== key.frame)
  list.push({ ...key, value: [...key.value] as Vec3 })
  list.sort((a, b) => a.frame - b.frame)
  return { ...anim, tracks: { ...anim.tracks, [nodeId]: { ...tracks, [prop]: list } } }
}

/** Changes one key's value or interpolation (no-op when the key does not exist). */
export function updateKey(anim: AnimationData, nodeId: string, prop: AnimProperty, frame: number, patch: Partial<Pick<Keyframe, 'value' | 'interp' | 'easing'>>): AnimationData {
  const tracks = anim.tracks[nodeId]
  const list = tracks?.[prop]
  const i = list?.findIndex((k) => k.frame === frame) ?? -1
  if (!tracks || !list || i < 0) return anim
  const next = list.slice()
  next[i] = { ...next[i]!, ...patch, ...(patch.value ? { value: [...patch.value] as Vec3 } : {}) }
  return { ...anim, tracks: { ...anim.tracks, [nodeId]: { ...tracks, [prop]: next } } }
}

/** Removes every key of the node at `frame` (all properties). */
export function removeKeysAt(anim: AnimationData, nodeId: string, frame: number): AnimationData {
  const tracks = anim.tracks[nodeId]
  if (!tracks) return anim
  const next: NodeTracks = {}
  for (const p of ANIM_PROPERTIES) {
    const list = (tracks[p] ?? []).filter((k) => k.frame !== frame)
    if (list.length) next[p] = list
  }
  const all = { ...anim.tracks }
  if (Object.keys(next).length) all[nodeId] = next
  else delete all[nodeId]
  return { ...anim, tracks: all }
}

/** Moves the node's keys from one frame to another (replacing what was there). */
export function moveKeys(anim: AnimationData, nodeId: string, from: number, to: number): AnimationData {
  if (from === to) return anim
  const tracks = anim.tracks[nodeId]
  if (!tracks) return anim
  const next: NodeTracks = {}
  for (const p of ANIM_PROPERTIES) {
    const list = tracks[p]
    if (!list) continue
    const moving = list.find((k) => k.frame === from)
    const rest = list.filter((k) => k.frame !== from && (!moving || k.frame !== to))
    if (moving) rest.push({ ...moving, frame: to })
    rest.sort((a, b) => a.frame - b.frame)
    next[p] = rest
  }
  return { ...anim, tracks: { ...anim.tracks, [nodeId]: next } }
}

/** Drops tracks of nodes that no longer exist. */
export function pruneAnimation(anim: AnimationData, nodeIds: ReadonlySet<string>): AnimationData {
  const clips = pruneClips(anim.clips, nodeIds)
  const ids = Object.keys(anim.tracks)
  if (ids.every((id) => nodeIds.has(id)) && clips === anim.clips) return anim
  return {
    ...anim,
    tracks: Object.fromEntries(Object.entries(anim.tracks).filter(([id]) => nodeIds.has(id))),
    ...(clips ? { clips } : {}),
  }
}

function ease(t: number, e: Easing): number {
  switch (e) {
    case 'easeIn':
      return t * t
    case 'easeOut':
      return 1 - (1 - t) * (1 - t)
    case 'easeInOut':
      return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)
    default:
      return t
  }
}

/** Automatic tangent at key `i` for one component (frames as x), clamped at local extremes. */
function tangent(keys: readonly Keyframe[], i: number, c: number): number {
  const k = keys[i]!
  const prev = keys[i - 1]
  const next = keys[i + 1]
  if (!prev || !next) return 0 // flat at the ends: eases in and out of the first/last key
  const a = prev.value[c]!, b = k.value[c]!, d = next.value[c]!
  if ((b - a) * (d - b) <= 0) return 0 // local extreme: no overshoot
  return (d - a) / (next.frame - prev.frame)
}

/** Value of a track at `frame` (held before the first and after the last key). */
export function evaluateTrack(keys: readonly Keyframe[], frame: number): Vec3 | null {
  if (!keys.length) return null
  if (frame <= keys[0]!.frame) return [...keys[0]!.value] as Vec3
  const last = keys[keys.length - 1]!
  if (frame >= last.frame) return [...last.value] as Vec3
  let i = 0
  while (keys[i + 1]!.frame <= frame) i++
  const k0 = keys[i]!, k1 = keys[i + 1]!
  const span = k1.frame - k0.frame
  if (k0.interp === 'constant') return [...k0.value] as Vec3
  const t = ease((frame - k0.frame) / span, k0.easing)
  const out: Vec3 = [0, 0, 0]
  for (let c = 0; c < 3; c++) {
    const p0 = k0.value[c]!, p1 = k1.value[c]!
    if (k0.interp === 'linear') {
      out[c] = p0 + (p1 - p0) * t
      continue
    }
    const m0 = tangent(keys, i, c) * span, m1 = tangent(keys, i + 1, c) * span
    const t2 = t * t, t3 = t2 * t
    out[c] = (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1
  }
  return out
}

/** Animated transform values of a node at `frame` (only the animated properties). */
export function evaluateNode(anim: AnimationData | undefined, nodeId: string, frame: number): Partial<Record<AnimProperty, Vec3>> {
  const tracks = anim?.tracks[nodeId]
  const out: Partial<Record<AnimProperty, Vec3>> = {}
  if (!tracks) return out
  for (const p of ANIM_PROPERTIES) {
    const v = tracks[p] ? evaluateTrack(tracks[p]!, frame) : null
    if (v) out[p] = v
  }
  return out
}

/** Pose of every animated node at `frame`. */
export function evaluateAnimation(anim: AnimationData | undefined, frame: number): Map<string, Partial<Record<AnimProperty, Vec3>>> {
  const pose = new Map<string, Partial<Record<AnimProperty, Vec3>>>()
  for (const id of Object.keys(anim?.tracks ?? {})) {
    const p = evaluateNode(anim, id, frame)
    if (Object.keys(p).length) pose.set(id, p)
  }
  return pose
}
