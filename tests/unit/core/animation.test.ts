import { describe, expect, it } from 'vitest'
import {
  emptyAnimation, evaluateAnimation, evaluateTrack, isAnimated, keyFrames, moveKeys, pruneAnimation, removeKeysAt, setKey, type Keyframe,
} from '@/core/animation/animation'
import { deleteKeys, insertKeys, moveKeysCommand, transformWithKeys } from '@/core/commands/animation-commands'
import { addPrimitive, deleteNodes } from '@/core/commands/scene-commands'
import { createHistory, execute, undo } from '@/core/history/history'
import { createProject } from '@/core/project/factory'

const k = (frame: number, x: number, interp: Keyframe['interp'] = 'linear', easing: Keyframe['easing'] = 'auto'): Keyframe => ({ frame, value: [x, 0, 0], interp, easing })

describe('animation keyframes', () => {
  it('inserts, replaces, lists and removes keys', () => {
    let a = setKey(emptyAnimation(), 'n', 'position', k(10, 1))
    a = setKey(a, 'n', 'position', k(1, 0))
    a = setKey(a, 'n', 'scale', k(10, 2))
    a = setKey(a, 'n', 'position', k(10, 5)) // replaces
    expect(a.tracks.n!.position!.map((x) => x.frame)).toEqual([1, 10])
    expect(a.tracks.n!.position![1]!.value[0]).toBe(5)
    expect(keyFrames(a, ['n'])).toEqual([1, 10])
    expect(isAnimated(a, 'n')).toBe(true)
    a = removeKeysAt(a, 'n', 10)
    expect(keyFrames(a, ['n'])).toEqual([1])
    a = removeKeysAt(a, 'n', 1)
    expect(isAnimated(a, 'n')).toBe(false)
    expect(a.tracks.n).toBeUndefined()
  })

  it('interpolates linear, constant and holds outside the range', () => {
    expect(evaluateTrack([k(0, 0), k(10, 10)], 5)![0]).toBeCloseTo(5)
    expect(evaluateTrack([k(0, 0, 'constant'), k(10, 10)], 9)![0]).toBe(0)
    expect(evaluateTrack([k(0, 2), k(10, 10)], -5)![0]).toBe(2)
    expect(evaluateTrack([k(0, 2), k(10, 10)], 50)![0]).toBe(10)
  })

  it('bezier eases between keys and never overshoots an extreme', () => {
    const keys = [k(0, 0, 'bezier'), k(10, 10, 'bezier'), k(20, 0, 'bezier')]
    const early = evaluateTrack(keys, 2)![0]
    expect(early).toBeLessThan(2) // slow start (flat tangent at the first key)
    for (let f = 0; f <= 20; f += 0.5) expect(evaluateTrack(keys, f)![0]).toBeLessThanOrEqual(10 + 1e-9)
    expect(evaluateTrack(keys, 10)![0]).toBeCloseTo(10)
    // A monotonic middle key keeps the motion going (non-zero slope).
    const mono = [k(0, 0, 'bezier'), k(10, 10, 'bezier'), k(20, 20, 'bezier')]
    expect(evaluateTrack(mono, 10.5)![0]).toBeGreaterThan(10)
  })

  it('applies easing presets to the timing', () => {
    expect(evaluateTrack([k(0, 0, 'linear', 'easeIn'), k(10, 10)], 5)![0]).toBeCloseTo(2.5)
    expect(evaluateTrack([k(0, 0, 'linear', 'easeOut'), k(10, 10)], 5)![0]).toBeCloseTo(7.5)
  })

  it('moves keys, prunes deleted nodes and evaluates a pose', () => {
    let a = setKey(setKey(emptyAnimation(), 'n', 'position', k(1, 0)), 'n', 'position', k(10, 10))
    a = setKey(a, 'gone', 'scale', k(1, 1))
    a = moveKeys(a, 'n', 10, 20)
    expect(keyFrames(a, ['n'])).toEqual([1, 20])
    a = pruneAnimation(a, new Set(['n']))
    expect(Object.keys(a.tracks)).toEqual(['n'])
    const pose = evaluateAnimation(a, 11)
    expect(pose.get('n')!.position![0]).toBeCloseTo(5.263, 2)
    expect(pose.get('n')!.rotation).toBeUndefined()
  })
})

describe('animation commands', () => {
  const opts = { interp: 'linear' as const, easing: 'auto' as const }
  it('keys current transforms, keys edits, moves and deletes keys, and prunes deleted nodes', () => {
    const add = addPrimitive('cube', 'A')
    let h = execute(createHistory(createProject()), add)
    const id = add.selectAfter![0]!
    h = execute(h, insertKeys([id], 1, opts))
    expect(h.present.scene.animation!.tracks[id]!.position![0]!.value).toEqual(h.present.scene.nodes[id]!.transform.position)
    h = execute(h, transformWithKeys([{ id, transform: { position: [4, 0, 0] } }], 20, opts))
    expect(h.present.scene.nodes[id]!.transform.position).toEqual([4, 0, 0])
    expect(h.present.scene.animation!.tracks[id]!.position!.map((k) => k.frame)).toEqual([1, 20])
    expect(h.present.scene.animation!.tracks[id]!.rotation!.map((k) => k.frame)).toEqual([1]) // only edited props get keys
    h = execute(h, moveKeysCommand([id], 20, 30))
    expect(h.present.scene.animation!.tracks[id]!.position!.map((k) => k.frame)).toEqual([1, 30])
    h = execute(h, deleteKeys([id], 30))
    expect(h.present.scene.animation!.tracks[id]!.position!.map((k) => k.frame)).toEqual([1])
    h = undo(h)
    expect(h.present.scene.animation!.tracks[id]!.position!.map((k) => k.frame)).toEqual([1, 30])
    h = execute(h, deleteNodes([id]))
    expect(h.present.scene.animation!.tracks[id]).toBeUndefined()
  })
})

describe('curve editor edits', () => {
  it('changes one key value or interpolation and leaves the rest', async () => {
    const { updateKey } = await import('@/core/animation/animation')
    let a = setKey(setKey(emptyAnimation(), 'n', 'position', k(1, 0)), 'n', 'position', k(10, 10))
    a = updateKey(a, 'n', 'position', 10, { value: [3, 1, 2] })
    a = updateKey(a, 'n', 'position', 1, { interp: 'constant', easing: 'easeIn' })
    expect(a.tracks.n!.position![1]!.value).toEqual([3, 1, 2])
    expect(a.tracks.n!.position![0]!.interp).toBe('constant')
    expect(updateKey(a, 'n', 'position', 99, { interp: 'linear' })).toBe(a)
  })
})
