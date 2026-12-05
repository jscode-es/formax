import { describe, expect, it } from 'vitest'
import { pruneAnimation, setKey, type AnimationData, type Keyframe } from '@/core/animation/animation'
import { allClips, deleteActiveClip, FIRST_CLIP_ID, listClips, newClip, renameActiveClip, switchClip } from '@/core/animation/clips'
import { addAnimationClip, selectAnimationClip } from '@/core/commands/animation-commands'
import { createProject } from '@/core/project/factory'

const key = (frame: number): Keyframe => ({ frame, value: [frame, 0, 0], interp: 'linear', easing: 'auto' })
const walk: AnimationData = setKey({ tracks: {} }, 'n1', 'position', key(10))

describe('animation clips', () => {
  it('treats a file from before clips as one clip with the default name', () => {
    expect(listClips(walk, 'Clip 1')).toEqual([{ id: FIRST_CLIP_ID, name: 'Clip 1', active: true }])
    expect(listClips(undefined, 'Clip 1')).toHaveLength(1)
  })

  it('creates, switches, renames and keeps each clip with its own keys', () => {
    let a = newClip(walk, 'c2', 'Correr', 'Andar')
    expect(a.tracks).toEqual({}) // the new clip starts empty
    a = setKey(a, 'n1', 'position', key(5))
    expect(listClips(a, 'Andar').map((c) => [c.name, c.active])).toEqual([['Correr', true], ['Andar', false]])

    a = switchClip(a, FIRST_CLIP_ID, 'Andar')
    expect(a.tracks.n1!.position![0]!.frame).toBe(10) // Andar's key is back
    a = renameActiveClip(a, 'Caminar')
    expect(allClips(a, '?').map((c) => [c.name, c.tracks.n1!.position![0]!.frame])).toEqual([['Caminar', 10], ['Correr', 5]])
    expect(switchClip(a, 'missing', '?')).toBe(a)
  })

  it('deletes the active clip, never the last one', () => {
    const two = newClip(walk, 'c2', 'Correr', 'Andar')
    const afterDelete = deleteActiveClip(two)
    expect(listClips(afterDelete, 'Andar').map((c) => c.name)).toEqual(['Andar'])
    expect(afterDelete.tracks.n1!.position).toHaveLength(1)
    const emptied = deleteActiveClip(afterDelete)
    expect(emptied.tracks).toEqual({})
    expect(listClips(emptied, 'Andar')).toHaveLength(1)
  })

  it('prunes deleted nodes from every clip', () => {
    const a = newClip(walk, 'c2', 'Correr', 'Andar')
    const pruned = pruneAnimation(a, new Set())
    expect(pruned.clips![0]!.tracks).toEqual({})
    expect(pruneAnimation(a, new Set(['n1']))).toBe(a)
  })

  it('works as undoable document commands with stable ids on redo', () => {
    const scene = { ...createProject().scene, animation: walk }
    const add = addAnimationClip('Saltar', 'Andar')
    const once = add.apply(scene)
    expect(add.apply(scene).animation!.clipId).toBe(once.animation!.clipId)
    const back = selectAnimationClip(FIRST_CLIP_ID, 'Andar', 'Andar').apply(once)
    expect(back.animation!.tracks).toEqual(walk.tracks)
  })
})
