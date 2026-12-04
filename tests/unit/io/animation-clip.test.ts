import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { insertKeys, transformWithKeys } from '@/core/commands/animation-commands'
import { addPrimitive } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { buildAnimationClip } from '@/io/exporters/animation-clip'

describe('glTF animation clip', () => {
  it('samples each animated node once per frame, relative to the start frame', () => {
    const add = addPrimitive('cube', 'A')
    let scene = add.apply(createProject().scene)
    const id = add.selectAfter![0]!
    const opts = { interp: 'bezier' as const, easing: 'auto' as const }
    scene = insertKeys([id], 1, opts, ['position']).apply(scene)
    scene = transformWithKeys([{ id, transform: { position: [5, 0, 0], rotation: [0, Math.PI / 2, 0] } }], 25, opts).apply(scene)
    const obj = new THREE.Object3D()
    const clip = buildAnimationClip(scene, (n) => (n === id ? obj : undefined), { fps: 24, start: 1 })!
    expect(clip.tracks.map((t) => t.name.split('.')[1])).toEqual(['position', 'quaternion'])
    const pos = clip.tracks[0]!
    expect(pos.times.length).toBe(25)
    expect(pos.times[0]).toBe(0)
    expect(pos.times[24]).toBeCloseTo(1)
    expect(pos.values[24 * 3]).toBeCloseTo(5)
    expect(clip.duration).toBeCloseTo(1)
    // Every track of a node shares its frame range (the rotation key is held before frame 25).
    expect(clip.tracks[1]!.times.length).toBe(25)
    expect(clip.tracks[1]!.values[1]).toBeCloseTo(Math.SQRT1_2) // quaternion y of a 90° turn
  })

  it('returns null without keys', () => {
    expect(buildAnimationClip(createProject().scene, () => undefined, { fps: 24, start: 1 })).toBeNull()
  })
})
