import { describe, expect, it } from 'vitest'
import { addPrimitive, restOnGround, sceneToContent, setTransform } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'

describe('restOnGround', () => {
  it('lifts content centred on the origin so its lowest point is at y = 0', () => {
    const add = addPrimitive('cube', 'Cubo')
    // 1 m cube centred on the origin, like a generated model.
    const scene = setTransform(add.selectAfter![0]!, { position: [0, 0, 0] }).apply(add.apply(createProject().scene))
    const content = restOnGround(sceneToContent(scene))
    const root = content.nodes.find((n) => !n.parentId)!
    expect(root.transform.position[1]).toBeCloseTo(0.5)
  })

  it('also lowers floating content and accounts for scale', () => {
    const add = addPrimitive('cube', 'Cubo')
    const id = add.selectAfter![0]!
    let scene = add.apply(createProject().scene)
    scene = setTransform(id, { position: [1, 3, 0], scale: [1, 2, 1] }).apply(scene)
    const root = restOnGround(sceneToContent(scene)).nodes.find((n) => !n.parentId)!
    expect(root.transform.position).toEqual([1, 1, 0]) // half height is 1 m after scaling
  })
})
