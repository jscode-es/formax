import { describe, expect, it } from 'vitest'
import { computeBounds } from '@/geometry/mesh/mesh-data'
import { evaluateModifiers, loopSubdivide, mirror } from '@/geometry/modifiers'
import { createCube } from '@/geometry/primitives'

describe('modifiers', () => {
  it('mirror doubles a half-space mesh and welds the seam', () => {
    // A cube moved to x ∈ [0, 1] mirrors to x ∈ [-1, 1].
    const cube = createCube()
    const shifted = { ...cube, positions: cube.positions.map((v, i) => (i % 3 === 0 ? v + 0.5 : v)) }
    const out = mirror(shifted, 'x')
    const b = computeBounds(out)
    expect(b.min[0]).toBeCloseTo(-1)
    expect(b.max[0]).toBeCloseTo(1)
    expect(out.indices.length).toBe(cube.indices.length * 2)
    // 8 welded corners per cube, the 4 on the seam shared → 12.
    expect(out.positions.length / 3).toBe(12)
  })

  it('Loop subdivision quadruples triangles and shrinks the cube towards a sphere', () => {
    const out = loopSubdivide(createCube())
    expect(out.indices.length / 3).toBe(48)
    // Corners (|x|+|y|+|z| = 1.5 on the unit cube) move inwards; face-diagonal points may stay on the face.
    let maxL1 = 0
    for (let i = 0; i < out.positions.length; i += 3) {
      maxL1 = Math.max(maxL1, Math.abs(out.positions[i]!) + Math.abs(out.positions[i + 1]!) + Math.abs(out.positions[i + 2]!))
    }
    expect(maxL1).toBeLessThan(1.5)
  })

  it('evaluates a stack and skips disabled modifiers', () => {
    const cube = createCube()
    const levels2 = evaluateModifiers(cube, [{ id: 's', type: 'subdivision', enabled: true, levels: 2 }])
    expect(levels2.indices.length / 3).toBe(12 * 16)
    expect(evaluateModifiers(cube, [{ id: 's', type: 'subdivision', enabled: false, levels: 2 }])).toBe(cube)
  })
})
