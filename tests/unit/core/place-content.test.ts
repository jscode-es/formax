import { describe, expect, it } from 'vitest'
import { addPrimitive, contentBounds, placeContent, sceneToContent, setAiStyle, setTransform } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'

/** 1 m cube centred on the origin, like a generated model. */
function cube() {
  const add = addPrimitive('cube', 'Cubo')
  const scene = setTransform(add.selectAfter![0]!, { position: [0, 0, 0] }).apply(add.apply(createProject().scene))
  return sceneToContent(scene)
}

describe('placeContent', () => {
  it('rests content on the ground without scaling by default', () => {
    const { content, bounds } = placeContent(cube(), { height: null, minX: null })
    const b = contentBounds(content)!
    expect(b.min[1]).toBeCloseTo(0)
    expect(b.max[1]).toBeCloseTo(1)
    expect(bounds!.max[1]).toBeCloseTo(1)
  })

  it('scales to a target height and starts at minX (pieces in a row)', () => {
    const { content, bounds } = placeContent(cube(), { height: 2, minX: 3 })
    const b = contentBounds(content)!
    expect(b.min[1]).toBeCloseTo(0)
    expect(b.max[1]).toBeCloseTo(2)
    expect(b.min[0]).toBeCloseTo(3)
    expect(b.max[0]).toBeCloseTo(5)
    expect(bounds!.min[0]).toBeCloseTo(3)
    expect(bounds!.max[0]).toBeCloseTo(5)
  })
})

describe('setAiStyle', () => {
  it('sets and clears the project style', () => {
    const scene = setAiStyle('style-1').apply(createProject().scene)
    expect(scene.aiStyleId).toBe('style-1')
    expect('aiStyleId' in setAiStyle(null).apply(scene)).toBe(false)
  })
})
