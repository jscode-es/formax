import { describe, expect, it } from 'vitest'
import { fitQuadruped, quadrupedSpecs } from '@/geometry/rig/quadruped'
import { buildBones, type V3 } from '@/geometry/rig/rig'

/** Point-cloud "dog": body along Z at y 0.5–0.7, four legs at x ±0.12, neck and head in front, tail behind. */
function dog(): Float32Array {
  const pts: number[] = []
  const tube = (a: V3, b: V3, r: number) => {
    for (let i = 0; i <= 40; i++) {
      const t = i / 40
      const c = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
      for (let k = 0; k < 10; k++) {
        const ang = (k / 10) * Math.PI * 2
        // Ring around the main axis of the tube (approximate: X/Y for Z tubes, X/Z for vertical ones).
        const vertical = Math.abs(b[1] - a[1]) > Math.abs(b[2] - a[2])
        pts.push(c[0]! + Math.cos(ang) * r, c[1]! + (vertical ? 0 : Math.sin(ang) * r), c[2]! + (vertical ? Math.sin(ang) * r : 0))
      }
    }
  }
  tube([0, 0.6, 0.15], [0, 0.6, 0.75], 0.12) // body
  for (const x of [0.12, -0.12]) {
    tube([x, 0.5, 0.25], [x, 0, 0.25], 0.04) // hind leg
    tube([x, 0.5, 0.65], [x, 0, 0.65], 0.04) // front leg
  }
  tube([0, 0.65, 0.75], [0, 0.85, 0.9], 0.05) // neck
  tube([0, 0.88, 0.9], [0, 0.85, 1.0], 0.07) // head
  tube([0, 0.62, 0.15], [0, 0.55, 0], 0.02) // tail
  return new Float32Array(pts)
}

describe('quadruped rig', () => {
  it('builds a connected skeleton with mirrored legs', () => {
    const specs = quadrupedSpecs({ min: [-0.2, 0, 0], max: [0.2, 1, 1] })
    expect(specs).toHaveLength(10 + 16)
    expect(specs.filter((s) => s.name.endsWith('.L'))).toHaveLength(8)
    expect(buildBones(specs)).toHaveLength(26)
  })

  it('fits the legs and spine to the mesh', () => {
    const p = dog()
    const box = { min: [-0.24, 0, 0] as V3, max: [0.24, 1.0, 1.07] as V3 }
    const specs = fitQuadruped(p, box)
    const b = (n: string) => specs.find((s) => s.name === n)!
    // Legs run down the middle of the leg tubes.
    expect(b('FrontLowerLeg.L').head[0]).toBeCloseTo(0.12, 1)
    expect(b('FrontLowerLeg.L').head[2]).toBeCloseTo(0.65, 1)
    expect(b('HindLowerLeg.R').head[0]).toBeCloseTo(-0.12, 1)
    expect(b('HindLowerLeg.R').head[2]).toBeCloseTo(0.25, 1)
    // The spine stays inside the body (y 0.48–0.72) and on the centre line.
    for (const n of ['Hips', 'Spine', 'Spine1', 'Chest']) {
      expect(b(n).head[1]).toBeGreaterThan(0.48)
      expect(b(n).head[1]).toBeLessThan(0.72)
      expect(Math.abs(b(n).head[0])).toBeLessThan(0.02)
    }
    // The head points forward and chains stay connected.
    expect(b('Head').tail[2]).toBeGreaterThan(b('Head').head[2])
    expect(b('FrontLowerLeg.L').head).toEqual(b('FrontUpperLeg.L').tail)
  })
})
