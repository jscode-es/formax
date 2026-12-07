import { describe, expect, it } from 'vitest'
import { addIkTarget, addSkeleton, removeIkTargets } from '@/core/commands/rig-commands'
import { setTransforms } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import type { Scene } from '@/core/project/types'
import { applyIkTargets, hasIkTargets, ikConstrainedBones } from '@/lib/rig/ik-constraints'
import { worldOf } from '@/lib/rig/ik-drag'

function setup() {
  const sk = addSkeleton('E', [
    { name: 'Upper', parent: null, head: [0, 1, 0], tail: [0.3, 1, 0] },
    { name: 'Lower', parent: 'Upper', head: [0.3, 1, 0], tail: [0.55, 1, 0] },
    { name: 'Hand', parent: 'Lower', head: [0.55, 1, 0], tail: [0.65, 1, 0] },
  ])
  const scene = sk.apply(createProject().scene)
  const id = (name: string) => Object.values(scene.nodes).find((n) => n.name === name)!.id
  return { scene, hand: id('Hand') }
}

describe('IK targets', () => {
  it('pulls the joint to its target in the evaluated pose, without touching the document', () => {
    const { scene: base, hand } = setup()
    let scene = addIkTarget(hand, 'Hand IK', [0.55, 1, 0], 2).apply(base) as Scene
    expect(hasIkTargets(scene)).toBe(true)
    const targetId = (scene.nodes[hand] as { ik?: { targetId: string } }).ik!.targetId
    expect(scene.nodes[targetId]?.kind).toBe('group')
    // Move the target within reach: the pose brings the wrist there.
    scene = setTransforms([{ id: targetId, transform: { position: [0.45, 0.85, 0] } }]).apply(scene) as Scene
    const pose = applyIkTargets(scene, new Map())
    const w = worldOf(scene, pose, hand)
    expect(w[12]).toBeCloseTo(0.45, 2)
    expect(w[13]).toBeCloseTo(0.85, 2)
    expect(pose.size).toBe(2)
    expect(ikConstrainedBones(scene)).toEqual([hand])
  })

  it('removes the target and its empty', () => {
    const { scene: base, hand } = setup()
    const scene = addIkTarget(hand, 'Hand IK', [0.55, 1, 0], 2).apply(base) as Scene
    const targetId = (scene.nodes[hand] as { ik?: { targetId: string } }).ik!.targetId
    const cleared = removeIkTargets([hand]).apply(scene) as Scene
    expect((cleared.nodes[hand] as { ik?: unknown }).ik).toBeUndefined()
    expect(cleared.nodes[targetId]).toBeUndefined()
    expect(hasIkTargets(cleared)).toBe(false)
  })

  it('ignores a target that no longer exists', () => {
    const { scene: base, hand } = setup()
    const scene = addIkTarget(hand, 'Hand IK', [0.55, 1, 0], 2).apply(base) as Scene
    const targetId = (scene.nodes[hand] as { ik?: { targetId: string } }).ik!.targetId
    const { [targetId]: _, ...nodes } = scene.nodes
    expect(applyIkTargets({ ...scene, nodes }, new Map()).size).toBe(0)
  })
})
