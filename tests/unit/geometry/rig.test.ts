import { describe, expect, it } from 'vitest'
import { fitHumanoid } from '@/geometry/rig/fit'
import { boneWorlds, buildBones, humanoidSpecs, mirrorName } from '@/geometry/rig/rig'

describe('skeleton math', () => {
  it('builds local transforms that reproduce every head and tail', () => {
    const specs = humanoidSpecs({ min: [-0.9, 0, -0.2], max: [0.9, 1.8, 0.2] })
    const built = buildBones(specs)
    const worlds = boneWorlds(built)
    for (const s of specs) {
      const w = worlds.get(s.name)!
      const b = built.find((x) => x.name === s.name)!
      // Head = origin of the bone matrix; tail = origin + length along local +Y.
      expect(w[12]).toBeCloseTo(s.head[0], 6)
      expect(w[13]).toBeCloseTo(s.head[1], 6)
      expect(w[14]).toBeCloseTo(s.head[2], 6)
      expect(w[12]! + w[4]! * b.length).toBeCloseTo(s.tail[0], 6)
      expect(w[13]! + w[5]! * b.length).toBeCloseTo(s.tail[1], 6)
      expect(w[14]! + w[6]! * b.length).toBeCloseTo(s.tail[2], 6)
    }
  })

  it('makes a 21-bone humanoid with T-pose arms on wide models and hanging arms on narrow ones', () => {
    const wide = humanoidSpecs({ min: [-0.9, 0, -0.2], max: [0.9, 1.8, 0.2] })
    expect(wide).toHaveLength(21)
    const handL = wide.find((b) => b.name === 'Hand.L')!
    expect(handL.tail[0]).toBeCloseTo(0.9)
    expect(handL.tail[1]).toBeCloseTo(0.82 * 1.8)
    const narrow = humanoidSpecs({ min: [-0.4, 0, -0.2], max: [0.4, 1.8, 0.2] })
    expect(narrow.find((b) => b.name === 'Hand.L')!.tail[1]).toBeLessThan(0.5 * 1.8)
    expect(narrow.find((b) => b.name === 'UpperLeg.R')!.head[0]).toBeLessThan(0)
  })

  it('handles bones pointing straight down and mirrors names', () => {
    const [b] = buildBones([{ name: 'a', parent: null, head: [0, 1, 0], tail: [0, 0, 0] }])
    const w = boneWorlds([b!]).get('a')!
    expect(w[13]! + w[5]! * b!.length).toBeCloseTo(0)
    expect(mirrorName('Hand.L')).toBe('Hand.R')
    expect(mirrorName('arm_r')).toBe('arm_l')
    expect(mirrorName('Spine')).toBeNull()
  })
})

describe('fitting the humanoid to the mesh', () => {
  /** Point-cloud stick figure: 1.8 m tall, arms drooping to 1.35 m at the hands, legs at ±0.1 m. */
  function figure(): Float32Array {
    const pts: number[] = []
    const tube = (a: number[], b: number[], r: number) => {
      for (let i = 0; i <= 60; i++) {
        const t = i / 60
        const c = [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t]
        for (let k = 0; k < 8; k++) {
          const ang = (k / 8) * Math.PI * 2
          pts.push(c[0]! + Math.cos(ang) * r * (Math.abs(b[0]! - a[0]!) > 0.3 ? 0 : 1), c[1]! + Math.sin(ang) * r * (Math.abs(b[0]! - a[0]!) > 0.3 ? 1 : 0), c[2]! + Math.sin(ang) * r)
        }
      }
    }
    tube([0, 0.9, 0], [0, 1.6, 0], 0.15) // torso
    tube([0, 1.6, 0], [0, 1.8, 0], 0.09) // head
    for (const s of [1, -1]) {
      tube([s * 0.1, 0, 0], [s * 0.1, 0.9, 0], 0.07) // leg
      tube([s * 0.2, 1.42, 0], [s * 0.9, 1.35, 0], 0.04) // drooping arm
    }
    return new Float32Array(pts)
  }

  it('moves joints to the centre of the limbs', () => {
    const p = figure()
    const box = { min: [-0.94, 0, -0.15] as [number, number, number], max: [0.94, 1.8, 0.15] as [number, number, number] }
    const specs = fitHumanoid(p, box)
    const leg = specs.find((s) => s.name === 'LowerLeg.L')!
    expect(leg.head[0]).toBeCloseTo(0.1, 1)
    const wrist = specs.find((s) => s.name === 'LowerArm.L')!.tail
    // The template would put it at 0.82 × 1.8 = 1.476; the arm there is ~1.36.
    expect(wrist[1]).toBeLessThan(1.4)
    expect(wrist[1]).toBeGreaterThan(1.33)
    // Chained bones stay connected.
    const ua = specs.find((s) => s.name === 'UpperArm.L')!, la = specs.find((s) => s.name === 'LowerArm.L')!
    expect(la.head).toEqual(ua.tail)
  })

  it('finds T-pose arms on cartoon proportions (arm span under 0.6 × the height)', () => {
    const pts: number[] = []
    const line = (a: number[], b: number[]) => {
      for (let i = 0; i <= 80; i++) {
        const t = i / 80
        pts.push(a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t)
      }
    }
    for (let k = -2; k <= 2; k++) line([k * 0.05, 0.8, 0], [k * 0.05, 1.25, 0]) // torso
    for (let k = -4; k <= 4; k++) line([k * 0.06, 1.35, 0], [k * 0.06, 1.8, 0]) // big head
    for (const s of [1, -1]) {
      line([s * 0.1, 0, 0], [s * 0.1, 0.8, 0]) // leg
      line([s * 0.15, 1.3, 0], [s * 0.48, 1.3, 0]) // short arm straight out
    }
    const box = { min: [-0.48, 0, -0.1] as [number, number, number], max: [0.48, 1.8, 0.1] as [number, number, number] }
    const wrist = fitHumanoid(new Float32Array(pts), box).find((s) => s.name === 'LowerArm.L')!.tail
    expect(Math.abs(wrist[0])).toBeGreaterThan(0.3)
    expect(wrist[1]).toBeGreaterThan(1.2)
  })
})
