import { describe, expect, it } from 'vitest'
import { bakeMaps, dilate, mergeBake } from '@/geometry/bake/bake'
import { createCube, createSphere } from '@/geometry/primitives'
import { TriangleBVH } from '@/geometry/spatial/bvh'
import { smartUnwrap } from '@/geometry/uv/unwrap'

function bruteForce(p: Float32Array, idx: Uint32Array, o: number[], d: number[]): number | null {
  let best: number | null = null
  for (let t = 0; t < idx.length / 3; t++) {
    const [a, b, c] = [idx[t * 3]! * 3, idx[t * 3 + 1]! * 3, idx[t * 3 + 2]! * 3]
    const e1 = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!]
    const e2 = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!]
    const h = [d[1]! * e2[2]! - d[2]! * e2[1]!, d[2]! * e2[0]! - d[0]! * e2[2]!, d[0]! * e2[1]! - d[1]! * e2[0]!]
    const det = e1[0]! * h[0]! + e1[1]! * h[1]! + e1[2]! * h[2]!
    if (Math.abs(det) < 1e-14) continue
    const s = [o[0]! - p[a]!, o[1]! - p[a + 1]!, o[2]! - p[a + 2]!]
    const u = (s[0]! * h[0]! + s[1]! * h[1]! + s[2]! * h[2]!) / det
    if (u < 0 || u > 1) continue
    const q = [s[1]! * e1[2]! - s[2]! * e1[1]!, s[2]! * e1[0]! - s[0]! * e1[2]!, s[0]! * e1[1]! - s[1]! * e1[0]!]
    const v = (d[0]! * q[0]! + d[1]! * q[1]! + d[2]! * q[2]!) / det
    if (v < 0 || u + v > 1) continue
    const tt = (e2[0]! * q[0]! + e2[1]! * q[1]! + e2[2]! * q[2]!) / det
    if (tt > 0 && (best === null || tt < best)) best = tt
  }
  return best
}

describe('TriangleBVH', () => {
  it('finds the same closest hits as brute force', () => {
    const s = createSphere(0.5, 32, 16)
    const bvh = new TriangleBVH(s.positions, s.indices)
    for (let i = 0; i < 200; i++) {
      const a = (i * 2.399) % (2 * Math.PI)
      const o = [Math.cos(a) * 2, ((i % 7) - 3) * 0.1, Math.sin(a) * 2]
      const len = Math.hypot(o[0]!, o[1]!, o[2]!)
      const d = [-o[0]! / len + 0.05, -o[1]! / len, -o[2]! / len]
      const hit = bvh.raycast(o[0]!, o[1]!, o[2]!, d[0]!, d[1]!, d[2]!, 0, 100)
      const ref = bruteForce(s.positions, s.indices, o, d)
      if (ref === null) expect(hit).toBeNull()
      else expect(Math.abs(hit!.t - ref)).toBeLessThan(1e-6)
    }
  })
})

describe('bakeMaps', () => {
  const low = smartUnwrap(createSphere(0.5, 32, 16), { margin: 0.02 })

  it('baking a mesh onto itself gives a flat normal map and no occlusion on a convex shape', () => {
    const r = bakeMaps(low, low, { size: 64, normal: true, ao: true, cage: 0.05, aoSamples: 8, aoDistance: 0.2 })
    expect(r.texels).toBeGreaterThan(64 * 64 * 0.2)
    expect(r.hits / r.texels).toBeGreaterThan(0.95)
    let dz = 0
    let n = 0
    for (let i = 0; i < 64 * 64; i++) {
      if (!r.mask[i]) continue
      expect(Math.abs(r.normal![i * 4]! - 128)).toBeLessThan(40)
      dz += r.normal![i * 4 + 2]!
      expect(r.ao![i * 4]!).toBeGreaterThan(200)
      n++
    }
    expect(dz / n).toBeGreaterThan(240)
  })

  it('bakes in row bands that merge into the same image', () => {
    const opts = { size: 32, normal: true, ao: false, cage: 0.05, aoSamples: 1, aoDistance: 0.1 }
    const whole = bakeMaps(low, low, opts)
    const merged = bakeMaps(low, low, { ...opts, rows: [0, 16] })
    mergeBake(merged, bakeMaps(low, low, { ...opts, rows: [16, 32] }))
    expect(Array.from(merged.mask)).toEqual(Array.from(whole.mask))
    expect(Array.from(merged.normal!)).toEqual(Array.from(whole.normal!))
  })

  it('a cube inside a box is occluded', () => {
    const cube = smartUnwrap(createCube(0.5), { margin: 0.02 })
    // Occluder: a big cube around it, inside out does not matter for any-hit rays.
    const shell = createCube(0.7)
    const merged = { positions: new Float32Array([...cube.positions, ...shell.positions]), indices: Uint32Array.from([...cube.indices, ...Array.from(shell.indices, (v) => v + cube.positions.length / 3)]) }
    const r = bakeMaps(cube, merged, { size: 32, normal: false, ao: true, cage: 0.01, aoSamples: 16, aoDistance: 1 })
    let sum = 0
    let n = 0
    for (let i = 0; i < 32 * 32; i++) if (r.mask[i]) (sum += r.ao![i * 4]!), n++
    expect(sum / n).toBeLessThan(60)
  })

  it('green points up the image (glTF), red to the right', () => {
    // Quad facing +Z with glTF UVs: v = 0 at the top (y = +1), u = 0 on the left (x = -1).
    const low = {
      positions: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
      uvs: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    }
    // Same quad with z = -0.2·(dx·x + dy·y): its normal leans towards (dx, dy).
    const tilted = (dx: number, dy: number) => ({
      positions: low.positions.map((v, i, p) => (i % 3 === 2 ? -0.2 * (dx * p[i - 2]! + dy * p[i - 1]!) : v)),
      indices: low.indices,
    })
    const mean = (high: { positions: Float32Array; indices: Uint32Array }, channel: number) => {
      const r = bakeMaps(low, high, { size: 16, normal: true, ao: false, cage: 0.5, aoSamples: 1, aoDistance: 0.1 })
      let sum = 0
      let n = 0
      for (let i = 0; i < 16 * 16; i++) if (r.mask[i]) (sum += r.normal![i * 4 + channel]!), n++
      return sum / n
    }
    expect(mean(tilted(0, 1), 1)).toBeGreaterThan(148)
    expect(mean(tilted(0, 1), 0)).toBeCloseTo(128, -1)
    expect(mean(tilted(1, 0), 0)).toBeGreaterThan(148)
    expect(mean(tilted(1, 0), 1)).toBeCloseTo(128, -1)
  })

  it('dilation fills the gaps around islands', () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4)
    const mask = new Uint8Array(16)
    mask[5] = 1
    rgba.set([200, 100, 50, 255], 5 * 4)
    dilate(rgba, mask, 4, 1, [0, 0, 0])
    expect(Array.from(rgba.subarray(0, 4))).toEqual([200, 100, 50, 255])
    expect(Array.from(rgba.subarray(15 * 4, 16 * 4))).toEqual([0, 0, 0, 255])
  })
})

describe('height baking', () => {
  it('measures how far a bigger cube is above a smaller one', async () => {
    const { heightToRgba } = await import('@/geometry/bake/bake')
    const small = smartUnwrap(createCube(1))
    const big = createCube(1.2)
    const r = bakeMaps(small, big, { size: 32, normal: false, ao: false, height: true, cage: 0.3, aoSamples: 1, aoDistance: 0.1 })
    let sum = 0
    let n = 0
    for (let i = 0; i < 32 * 32; i++) {
      if (!r.mask[i]) continue
      sum += r.height![i]!
      n++
    }
    // Faces 0.1 out; corners of a face are further along the low normal only at the edges.
    expect(sum / n).toBeGreaterThan(0.09)
    const { rgba, range } = heightToRgba(r.height!, r.mask)
    expect(range).toBeGreaterThan(0.09)
    const first = r.mask.indexOf(1)
    expect(rgba[first * 4]!).toBeGreaterThan(200)
  })
})
