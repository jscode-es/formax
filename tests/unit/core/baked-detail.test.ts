import { describe, expect, it } from 'vitest'
import { BAKE_DETAIL_FACES, bakeDetailOptions, worthBaking } from '@/core/ai/baked-detail'

describe('bake detail settings', () => {
  it('scale the cage and AO distance with the model', () => {
    const small = bakeDetailOptions(new Float32Array([0, 0, 0, 0.3, 0.4, 0]), 1024)
    const big = bakeDetailOptions(new Float32Array([0, 0, 0, 3, 4, 0]), 2048)
    expect(small.cage).toBeCloseTo(0.5 * 0.015)
    expect(big.cage).toBeCloseTo(5 * 0.015)
    expect(big.aoDistance).toBeCloseTo(0.5)
    expect(big.size).toBe(2048)
    expect(small.normal && small.ao).toBe(true)
  })

  it('never gives a zero cage', () => {
    expect(bakeDetailOptions(new Float32Array([1, 1, 1]), 1024).cage).toBeGreaterThan(0)
    expect(bakeDetailOptions(new Float32Array(), 1024).cage).toBeGreaterThan(0)
  })

  it('only bakes what the reduction actually simplifies', () => {
    expect(worthBaking(BAKE_DETAIL_FACES, 20000)).toBe(true)
    expect(worthBaking(21000, 20000)).toBe(false)
  })
})
