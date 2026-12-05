import { describe, expect, it } from 'vitest'
import { halfSpaceBox, mirrorHalf } from '@/geometry/retopo/symmetry'
import { polygonFaces, quadCount } from '@/geometry/mesh/quads'

/** Welded box x∈[0,1], y,z∈[0,1] as 6 quads (counter-clockwise from outside), like a remeshed half. */
function halfBox() {
  // prettier-ignore
  const positions = Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1])
  const quads: [number, number, number, number][] = [
    [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3] /* cap on x = 0 */, [1, 2, 6, 5],
  ]
  const indices: number[] = []
  const flags: number[] = []
  for (const [a, b, c, d] of quads) {
    indices.push(a, b, c, a, c, d)
    flags.push(1, 0)
  }
  return { positions, indices: Uint32Array.from(indices), quads: Uint8Array.from(flags) }
}

function signedVolume(p: Float32Array, idx: Uint32Array): number {
  let v = 0
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3
    v += (p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)) / 6
  }
  return v
}

describe('symmetric remesh helpers', () => {
  it('cuts with a closed box that covers x ≥ 0 and faces outwards', () => {
    const box = halfSpaceBox({ positions: Float32Array.from([-1, -2, -3, 1, 2, 3]) })
    expect(Math.min(...Array.from(box.positions).filter((_, i) => i % 3 === 0))).toBe(0)
    expect(signedVolume(box.positions, box.indices)).toBeGreaterThan(0)
  })

  it('drops the cap, mirrors and welds the seam into one closed mesh of quads', () => {
    const full = mirrorHalf(halfBox())
    expect(quadCount(full)).toBe(10) // 5 faces kept + 5 mirrored
    expect(polygonFaces(full).sizes.every((s) => s === 4)).toBe(true)
    expect(full.positions.length / 3).toBe(8 + 4) // the 4 seam vertices are shared
    expect(signedVolume(full.positions, full.indices)).toBeCloseTo(2, 6) // x∈[-1,1]: outwards everywhere
    // Closed: every edge is shared by exactly two triangles.
    const count = new Map<string, number>()
    for (let t = 0; t < full.indices.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const a = full.indices[t + k]!, b = full.indices[t + ((k + 1) % 3)]!
        const key = a < b ? `${a},${b}` : `${b},${a}`
        count.set(key, (count.get(key) ?? 0) + 1)
      }
    }
    expect([...count.values()].every((n) => n === 2)).toBe(true)
  })

  it('snaps near-plane vertices onto the seam', () => {
    const half = halfBox()
    half.positions[0] = 0.01 // a remesher rarely lands exactly on x = 0
    const full = mirrorHalf(half, 0.05)
    expect(Array.from(full.positions).filter((_, i) => i % 3 === 0).every((x) => x === 0 || Math.abs(x) === 1)).toBe(true)
  })
})
