/**
 * Animation clips (ADR 0017): several named animations per scene (idle, walk, run…), exported as
 * separate glTF animations. The active clip keeps living in `AnimationData.tracks`, so everything
 * that edits keyframes is unchanged; the others wait in `AnimationData.clips` and switching swaps
 * them. Pure and immutable, like the rest of src/core.
 */
import type { AnimationData, NodeTracks } from './animation'

export interface StoredClip {
  id: string
  name: string
  tracks: Readonly<Record<string, NodeTracks>>
}

export interface ClipInfo {
  id: string
  name: string
  active: boolean
}

/** Id and name of the active clip when a file has none yet (files from before clips). */
export const FIRST_CLIP_ID = 'clip-1'

export const activeClipId = (anim: AnimationData | undefined) => anim?.clipId ?? FIRST_CLIP_ID

/** Every clip, the active one first. `defaultName` names the active clip of older files. */
export function listClips(anim: AnimationData | undefined, defaultName: string): ClipInfo[] {
  const active = { id: activeClipId(anim), name: anim?.clipName ?? defaultName, active: true }
  return [active, ...(anim?.clips ?? []).map((c) => ({ id: c.id, name: c.name, active: false }))]
}

/** Every clip with its tracks (active one first), for exporting. */
export function allClips(anim: AnimationData | undefined, defaultName: string): StoredClip[] {
  if (!anim) return []
  return [{ id: activeClipId(anim), name: anim.clipName ?? defaultName, tracks: anim.tracks }, ...(anim.clips ?? [])]
}

function stashActive(anim: AnimationData, defaultName: string): StoredClip {
  return { id: activeClipId(anim), name: anim.clipName ?? defaultName, tracks: anim.tracks }
}

/** Starts an empty clip and makes it active; the current one is kept. */
export function newClip(anim: AnimationData, id: string, name: string, defaultName: string): AnimationData {
  return { ...anim, tracks: {}, clipId: id, clipName: name, clips: [...(anim.clips ?? []), stashActive(anim, defaultName)] }
}

/** Makes clip `id` the active one (no-op if it already is or does not exist). */
export function switchClip(anim: AnimationData, id: string, defaultName: string): AnimationData {
  const stored = anim.clips ?? []
  const target = stored.find((c) => c.id === id)
  if (!target || id === activeClipId(anim)) return anim
  const clips = stored.map((c) => (c.id === id ? stashActive(anim, defaultName) : c))
  return { ...anim, tracks: target.tracks, clipId: target.id, clipName: target.name, clips }
}

export function renameActiveClip(anim: AnimationData, name: string): AnimationData {
  return { ...anim, clipName: name }
}

/**
 * Deletes the active clip; the next stored one becomes active. The last clip is never removed:
 * it is emptied instead (a scene always has one clip).
 */
export function deleteActiveClip(anim: AnimationData): AnimationData {
  const [next, ...rest] = anim.clips ?? []
  if (!next) return { ...anim, tracks: {} }
  return { ...anim, tracks: next.tracks, clipId: next.id, clipName: next.name, clips: rest }
}

/** Drops the tracks of deleted nodes from the stored clips too. */
export function pruneClips(clips: readonly StoredClip[] | undefined, nodeIds: ReadonlySet<string>): readonly StoredClip[] | undefined {
  if (!clips?.length) return clips
  let changed = false
  const out = clips.map((c) => {
    const ids = Object.keys(c.tracks)
    if (ids.every((id) => nodeIds.has(id))) return c
    changed = true
    return { ...c, tracks: Object.fromEntries(Object.entries(c.tracks).filter(([id]) => nodeIds.has(id))) }
  })
  return changed ? out : clips
}
