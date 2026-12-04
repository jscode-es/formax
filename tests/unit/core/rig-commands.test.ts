import { describe, expect, it } from 'vitest'
import { addArmature, addChildBone, addSkeleton, mirrorBones, setBoneLength } from '@/core/commands/rig-commands'
import { createProject } from '@/core/project/factory'
import { worldMatrix } from '@/core/project/world'
import { humanoidSpecs } from '@/geometry/rig/rig'

describe('rig commands', () => {
  it('auto-rigs a humanoid whose bone heads land on the template joints', () => {
    const specs = humanoidSpecs({ min: [-0.9, 0, -0.2], max: [0.9, 1.8, 0.2] })
    const cmd = addSkeleton('Esqueleto', specs)
    const scene = cmd.apply(createProject().scene)
    const arm = scene.nodes[cmd.selectAfter![0]!]!
    expect(arm.kind).toBe('armature')
    const bones = Object.values(scene.nodes).filter((n) => n.kind === 'bone')
    expect(bones).toHaveLength(19)
    const hand = bones.find((b) => b.name === 'Hand.L')!
    const m = worldMatrix(scene, hand.id)
    const spec = specs.find((s) => s.name === 'Hand.L')!
    expect(m[12]).toBeCloseTo(spec.head[0], 5)
    expect(m[13]).toBeCloseTo(spec.head[1], 5)
    expect(scene.nodes[hand.parentId!]!.name).toBe('LowerArm.L')
  })

  it('adds an armature, chains child bones and sets lengths', () => {
    const a = addArmature('Arm', 'Raíz')
    let scene = a.apply(createProject().scene)
    const root = a.selectAfter![0]!
    const c = addChildBone(root, 'Hijo')
    scene = c.apply(scene)
    const child = scene.nodes[c.selectAfter![0]!]!
    expect(child.parentId).toBe(root)
    expect(child.transform.position).toEqual([0, 1, 0])
    expect(child.kind === 'bone' && child.length).toBeCloseTo(0.8)
    scene = setBoneLength(child.id, 2).apply(scene)
    expect(scene.nodes[child.id]!.kind === 'bone' && (scene.nodes[child.id] as { length: number }).length).toBe(2)
  })

  it('mirrors .L bones to .R across X with mirrored parents', () => {
    const specs = humanoidSpecs({ min: [-0.9, 0, -0.2], max: [0.9, 1.8, 0.2] }).filter((s) => !s.name.endsWith('.R'))
    const cmd = addSkeleton('E', specs)
    let scene = cmd.apply(createProject().scene)
    const armId = cmd.selectAfter![0]!
    scene = mirrorBones(armId).apply(scene)
    const handR = Object.values(scene.nodes).find((n) => n.name === 'Hand.R')!
    const handL = Object.values(scene.nodes).find((n) => n.name === 'Hand.L')!
    const r = worldMatrix(scene, handR.id), l = worldMatrix(scene, handL.id)
    expect(r[12]).toBeCloseTo(-l[12]!, 5)
    expect(r[13]).toBeCloseTo(l[13]!, 5)
    expect(scene.nodes[handR.parentId!]!.name).toBe('LowerArm.R')
    expect(Object.values(scene.nodes).filter((n) => n.kind === 'bone')).toHaveLength(19)
  })
})
