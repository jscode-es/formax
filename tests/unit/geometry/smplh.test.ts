import { describe, expect, it } from 'vitest'
import { actorAxes, parseSmplhJson } from '@/geometry/rig/smplh'
import type { Vec3 } from '@/geometry/rig/quat'

/** A standing SMPL-H body (52 joints, metres, Y up, facing +Z, actor's left = +X). */
function body(): Vec3[] {
  const j: Vec3[] = Array.from({ length: 52 }, () => [0, 1, 0] as Vec3)
  const set: Record<number, Vec3> = {
    0: [0, 0.95, 0], 1: [0.09, 0.88, 0], 2: [-0.09, 0.88, 0], 4: [0.1, 0.5, 0], 5: [-0.1, 0.5, 0], 7: [0.1, 0.08, 0], 8: [-0.1, 0.08, 0],
    10: [0.11, 0, 0.12], 11: [-0.11, 0, 0.12], 12: [0, 1.5, 0], 15: [0, 1.62, 0.02], 16: [0.18, 1.42, 0], 17: [-0.18, 1.42, 0],
    18: [0.45, 1.42, 0], 19: [-0.45, 1.42, 0], 20: [0.7, 1.42, 0], 21: [-0.7, 1.42, 0], 25: [0.8, 1.42, 0], 40: [-0.8, 1.42, 0],
  }
  for (const [i, p] of Object.entries(set)) j[Number(i)] = p
  return j
}

const encode = (keypoints: Vec3[][], fps = 30) => new TextEncoder().encode(JSON.stringify({ fps, joints: keypoints[0]!.length, keypoints }))

describe('motion from text (SMPL-H joints)', () => {
  it('maps the body joints in the actor axes, feet on the floor', () => {
    const { fps, frames } = parseSmplhJson(encode([body(), body()], 20))
    expect(fps).toBe(20)
    expect(frames).toHaveLength(2)
    const f = frames[0]!
    expect(f.hipL![0]).toBeGreaterThan(0) // actor's left = +X
    expect(f.wristL![0]).toBeCloseTo(0.7)
    expect(f.handL![0]).toBeCloseTo(0.8)
    expect(f.toeL![2]).toBeGreaterThan(0) // toes forward = +Z
    expect(Math.min(f.toeL![1], f.toeR![1])).toBeCloseTo(0)
    expect(f.head![1]).toBeCloseTo(1.62)
  })

  it('finds the axes from the body when the output is Z-up and turned', () => {
    // Rotate the body: Y up → Z up, and turned 90° about the new up axis.
    const turn = (p: Vec3): Vec3 => [p[2], p[0], p[1]]
    const a = actorAxes([body().map(turn)])
    expect(a.up[2]).toBeCloseTo(1)
    expect(a.left[1]).toBeCloseTo(1)
    const f = parseSmplhJson(encode([body().map(turn)])).frames[0]!
    expect(f.wristL![0]).toBeCloseTo(0.7)
    expect(f.head![1]).toBeCloseTo(1.62)
    expect(f.toeR![2]).toBeCloseTo(0.12)
  })

  it('skips broken frames and works without hand joints (22 joints)', () => {
    const short = body().slice(0, 22)
    const broken = [...short]
    broken[3] = [Number.NaN, 0, 0]
    const { frames } = parseSmplhJson(encode([short, broken, short]))
    expect(frames).toHaveLength(2)
    expect(frames[0]!.handL).toBeUndefined()
    expect(parseSmplhJson(new TextEncoder().encode('{"keypoints": []}')).frames).toEqual([])
  })
})
