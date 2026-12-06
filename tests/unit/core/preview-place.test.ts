import { describe, expect, it } from 'vitest'
import { placePreviewPoints } from '@/core/ai/preview-place'
import { addPrimitive, placeContent, sceneToContent, setTransform } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'

describe('preview placement', () => {
  // A 2 m tall shape centred on the origin, as generators return it.
  const pts = new Float32Array([-0.5, -1, -0.2, 0.5, 1, 0.2, 0, 0, 0])

  it('rests on the grid at its own size when there is no style or row', () => {
    const out = Array.from(placePreviewPoints(pts, { height: null, minX: null }))
    expect(out).toEqual([-0.5, 0, -0.2, 0.5, 2, 0.2, 0, 1, 0].map((v) => expect.closeTo(v, 6)))
  })

  it('scales to the style height and moves to the row place', () => {
    const out = placePreviewPoints(pts, { height: 1, minX: 3 })
    expect(out[0]).toBeCloseTo(3) // left edge at minX
    expect(out[1]).toBeCloseTo(0) // feet on the grid
    expect(out[4]).toBeCloseTo(1) // top at the style height
  })

  it('matches where placeContent puts the imported model', () => {
    // The cube's own vertices as preview points, and the cube imported and placed.
    const add = addPrimitive('cube', 'Cubo')
    const scene = setTransform(add.selectAfter![0]!, { position: [0, 0, 0] }).apply(add.apply(createProject().scene))
    const content = sceneToContent(scene)
    const positions = Object.values(content.meshes)[0]!.positions
    const placed = placeContent(content, { height: 2, minX: 3 })
    const out = placePreviewPoints(positions, { height: 2, minX: 3 })
    let minX = Infinity, minY = Infinity, maxY = -Infinity
    for (let i = 0; i < out.length; i += 3) {
      minX = Math.min(minX, out[i]!)
      minY = Math.min(minY, out[i + 1]!)
      maxY = Math.max(maxY, out[i + 1]!)
    }
    expect(minX).toBeCloseTo(placed.bounds!.min[0])
    expect(minY).toBeCloseTo(placed.bounds!.min[1])
    expect(maxY).toBeCloseTo(placed.bounds!.max[1])
  })
})
