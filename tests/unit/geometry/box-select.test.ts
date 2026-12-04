import { describe, expect, it } from 'vitest'
import { anyPointInRect, elementsInRect, pointInRect, rectFromClient } from '@/geometry/select/box-select'
import type { EditMesh } from '@/geometry/edit/edit-mesh'
import { selectMany } from '@/core/selection/selection'

/** Orthographic-like identity: NDC = (x, y), w = 1. */
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** w = -z (perspective-ish): points with z > 0 are behind the camera. */
const P = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0]

// Unit quad split in two faces: 0(-0.5,-0.5) 1(0.5,-0.5) 2(0.5,0.5) 3(-0.5,0.5), plus 4(1.5,0.5) 5(1.5,-0.5)
const mesh: EditMesh = {
  positions: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0, 1.5, 0.5, 0, 1.5, -0.5, 0],
  faces: [
    [0, 1, 2, 3],
    [1, 5, 4, 2],
  ],
  faceUvs: [[], []],
}

describe('box select', () => {
  it('converts client corners to an NDC rectangle in any drag direction', () => {
    expect(rectFromClient(150, 50, 50, 150, 200, 200)).toEqual([-0.5, -0.5, 0.5, 0.5])
  })

  it('tests points and rejects those behind the camera', () => {
    expect(pointInRect(I, 0.2, 0.2, 0, [0, 0, 1, 1])).toBe(true)
    expect(pointInRect(I, -0.2, 0.2, 0, [0, 0, 1, 1])).toBe(false)
    expect(pointInRect(P, 0.1, 0.1, -1, [-1, -1, 1, 1])).toBe(true)
    expect(pointInRect(P, 0.1, 0.1, 1, [-1, -1, 1, 1])).toBe(false)
  })

  it('finds any vertex inside, also when sampling', () => {
    expect(anyPointInRect(mesh.positions, I, [1.4, 0.4, 1.6, 0.6])).toBe(true)
    expect(anyPointInRect(mesh.positions, I, [3, 3, 4, 4])).toBe(false)
    const big = new Float32Array(3 * 100_000).fill(5)
    big.set([0, 0, 0], 3 * 50_000)
    expect(anyPointInRect(big, I, [-0.1, -0.1, 0.1, 0.1], 100_000)).toBe(true)
  })

  it('selects edit elements by mode', () => {
    const left: [number, number, number, number] = [-1, -1, 0.6, 1]
    expect(elementsInRect(mesh, 'vertex', I, left)).toEqual([0, 1, 2, 3])
    expect((elementsInRect(mesh, 'edge', I, left) as string[]).sort()).toEqual(['0_1', '0_3', '1_2', '2_3'])
    expect(elementsInRect(mesh, 'face', I, left)).toEqual([0])
    expect(elementsInRect(mesh, 'face', I, [-1, -1, 2, 1])).toEqual([0, 1])
  })
})

describe('selecting several nodes at once', () => {
  const sel = { ids: ['a'], activeId: 'a' }
  it('replaces, adds without duplicates and clears on an empty replace', () => {
    expect(selectMany(sel, ['b', 'c'])).toEqual({ ids: ['b', 'c'], activeId: 'c' })
    expect(selectMany(sel, ['a', 'b'], 'add')).toEqual({ ids: ['a', 'b'], activeId: 'b' })
    expect(selectMany(sel, ['a'], 'add')).toBe(sel)
    expect(selectMany(sel, [])).toEqual({ ids: [], activeId: null })
  })
})
