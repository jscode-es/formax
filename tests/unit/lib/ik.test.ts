import { describe, expect, it } from 'vitest'
import { addSkeleton } from '@/core/commands/rig-commands'
import { setTransforms } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import type { Scene } from '@/core/project/types'
import { worldMatrix } from '@/core/project/world'
import { ikChain, ikDragRotations, type IkDragState } from '@/lib/rig/ik-drag'

function setup() {
  const sk = addSkeleton('E', [
    { name: 'Upper', parent: null, head: [0, 1, 0], tail: [0.3, 1, 0] },
    { name: 'Lower', parent: 'Upper', head: [0.3, 1, 0], tail: [0.55, 1, 0] },
    { name: 'Hand', parent: 'Lower', head: [0.55, 1, 0], tail: [0.65, 1, 0] },
  ])
  const scene = sk.apply(createProject().scene)
  const id = (name: string) => Object.values(scene.nodes).find((n) => n.name === name)!.id
  return { scene, hand: id('Hand'), lower: id('Lower'), upper: id('Upper') }
}

describe('IK dragging', () => {
  it('turns the parent chain so the dragged joint follows the gizmo across a drag', () => {
    let { scene, hand, lower } = setup()
    const handT = scene.nodes[hand]!.transform
    let state: IkDragState | null = null
    // Two gizmo events of one drag, moving the wrist towards (0.45, 0.85) (within the arm's reach).
    for (const f of [0.4, 1]) {
      // The gizmo works in the forearm's current frame: the world offset turned into it.
      const m = worldMatrix(scene, lower)
      const d = [-0.1 * f, -0.15 * f, 0]
      const position: [number, number, number] = [
        handT.position[0] + m[0]! * d[0]! + m[1]! * d[1]! + m[2]! * d[2]!,
        handT.position[1] + m[4]! * d[0]! + m[5]! * d[1]! + m[6]! * d[2]!,
        handT.position[2] + m[8]! * d[0]! + m[9]! * d[1]! + m[10]! * d[2]!,
      ]
      const r = ikDragRotations(scene, new Map(), hand, { ...handT, position }, 'drag1', 2, state)!
      state = r.state
      scene = setTransforms(r.chain.map((c, i) => ({ id: c, transform: { rotation: r.rotations[i]! } }))).apply(scene) as Scene
    }
    // The hand keeps its place in its parent; its world joint reached the gizmo.
    expect(scene.nodes[hand]!.transform.position).toEqual(handT.position)
    const w = worldMatrix(scene, hand)
    expect(w[12]).toBeCloseTo(0.45, 2)
    expect(w[13]).toBeCloseTo(0.85, 2)
  })

  it('limits the chain to parent bones', () => {
    const { scene, hand, lower, upper } = setup()
    expect(ikChain(scene, hand, 2)).toEqual([upper, lower])
    expect(ikChain(scene, hand, 1)).toEqual([lower])
    expect(ikChain(scene, upper, 2)).toEqual([])
  })
})
