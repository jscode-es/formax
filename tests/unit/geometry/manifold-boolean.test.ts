import { describe, expect, it } from 'vitest'
import { createPrimitive } from '@/geometry/primitives'
import { manifoldBoolean, NotManifoldError } from '@/geometry/boolean/manifold'

const volume = (p: Float32Array, t: Uint32Array) => {
  let v = 0
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i]! * 3, b = t[i + 1]! * 3, c = t[i + 2]! * 3
    v += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6
  }
  return v
}
const shifted = (m: { positions: Float32Array; indices: Uint32Array }, dx: number) => ({ positions: m.positions.map((x, i) => (i % 3 === 0 ? x + dx : x)), indices: m.indices })

describe('Manifold booleans', () => {
  it('unions, subtracts and intersects closed cubes exactly', async () => {
    const cube = createPrimitive('cube') // 1 × 1 × 1
    const other = shifted(cube, 0.5)
    expect(volume(...Object.values(await manifoldBoolean(cube, [other], 'union')) as [Float32Array, Uint32Array])).toBeCloseTo(1.5, 5)
    expect(volume(...Object.values(await manifoldBoolean(cube, [other], 'difference')) as [Float32Array, Uint32Array])).toBeCloseTo(0.5, 5)
    expect(volume(...Object.values(await manifoldBoolean(cube, [other], 'intersect')) as [Float32Array, Uint32Array])).toBeCloseTo(0.5, 5)
  })

  it('reports open meshes so the caller can fall back', async () => {
    const plane = createPrimitive('plane')
    let err: unknown = null
    try {
      await manifoldBoolean(createPrimitive('cube'), [plane], 'union')
    } catch (e) {
      err = e
    }
    expect(err instanceof NotManifoldError && err.which === 1).toBe(true)
  })
})
