import { describe, expect, it } from 'vitest'
import { fitHumanoid } from '@/geometry/rig/fit'
import { fitHand, templateHand } from '@/geometry/rig/hand'
import { boneName, renameBones } from '@/geometry/rig/naming'
import { humanoidSpecs, mirrorName, type V3 } from '@/geometry/rig/rig'

/** Points on a capsule-ish tube from a to b. */
function tube(pts: number[], a: V3, b: V3, r: number, rings = 30) {
  for (let i = 0; i <= rings; i++) {
    const t = i / rings
    const c = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2
      pts.push(c[0]!, c[1]! + Math.cos(ang) * r, c[2]! + Math.sin(ang) * r)
    }
  }
}

/** A flat left hand in T-pose: palm from x 0 to 0.1, four fingers along +X, thumb forward (+Z). */
function hand(): Float32Array {
  const pts: number[] = []
  for (let x = 0; x <= 0.1; x += 0.005) for (let z = -0.04; z <= 0.04; z += 0.005) pts.push(x, 0.01, z, x, -0.01, z)
  const fingers: [number, number][] = [[0.03, 0.18], [0.01, 0.19], [-0.01, 0.185], [-0.03, 0.16]]
  for (const [z, end] of fingers) tube(pts, [0.1, 0, z], [end, 0, z], 0.007)
  tube(pts, [0.02, 0, 0.045], [0.08, -0.01, 0.1], 0.008)
  return new Float32Array(pts)
}

describe('finger bones', () => {
  it('finds the four fingers and the thumb on the mesh', () => {
    const fit = fitHand(hand(), [0, 0, 0], [0.19, 0, 0], 'L')
    const head = (n: string) => fit.specs.find((s) => s.name === n)!.head
    const tail = (n: string) => fit.specs.find((s) => s.name === n)!.tail
    expect(fit.specs).toHaveLength(15)
    expect(head('Index2.L')[2]).toBeCloseTo(0.03, 2)
    expect(head('Middle2.L')[2]).toBeCloseTo(0.01, 2)
    expect(head('Ring2.L')[2]).toBeCloseTo(-0.01, 2)
    expect(head('Little2.L')[2]).toBeCloseTo(-0.03, 2)
    // The little finger is the shortest; the middle one reaches the tip.
    expect(tail('Little3.L')[0]).toBeLessThan(0.165)
    expect(tail('Middle3.L')[0]).toBeGreaterThan(0.18)
    // The thumb points forward.
    expect(tail('Thumb3.L')[2]).toBeGreaterThan(0.08)
    expect(fit.specs.find((s) => s.name === 'Index1.L')!.parent).toBe('Hand.L')
    expect(fit.specs.find((s) => s.name === 'Index3.L')!.parent).toBe('Index2.L')
  })

  it('keeps finger chains inside a mitten and falls back to the template without vertices', () => {
    const pts: number[] = []
    tube(pts, [0, 0, 0], [0.19, 0, 0], 0.03)
    const fit = fitHand(new Float32Array(pts), [0, 0, 0], [0.19, 0, 0], 'R')
    expect(fit.specs).toHaveLength(15)
    for (const s of fit.specs) if (!s.name.startsWith('Thumb')) expect(Math.hypot(s.tail[1], s.tail[2])).toBeLessThan(0.04)
    const z = (n: string) => fit.specs.find((s) => s.name === n)!.head[2]
    expect(z('Index2.R')).toBeGreaterThan(z('Little2.R'))
    expect(fitHand(new Float32Array(0), [0, 0, 0], [0.19, 0, 0], 'R').specs).toEqual(templateHand([0, 0, 0], [0.19, 0, 0], 'R').specs)
  })

  it('adds 15 bones per hand and ends the hand bone at the knuckles', () => {
    const box = { min: [-0.9, 0, -0.2] as V3, max: [0.9, 1.8, 0.2] as V3 }
    const specs = humanoidSpecs(box, { fingers: true })
    expect(specs).toHaveLength(21 + 30)
    const handL = specs.find((s) => s.name === 'Hand.L')!
    expect(handL.tail[0]).toBeLessThan(0.9)
    expect(handL.tail).toEqual(specs.find((s) => s.name === 'Middle1.L')!.head)
    expect(specs.find((s) => s.name === 'Toes.R')!.parent).toBe('Foot.R')
  })

  it('puts the wrist where the hand starts to widen', () => {
    const pts: number[] = []
    tube(pts, [0, 0.9, 0], [0, 1.6, 0], 0.15)
    tube(pts, [0, 1.6, 0], [0, 1.8, 0], 0.09)
    for (const s of [1, -1]) {
      tube(pts, [s * 0.1, 0, 0], [s * 0.1, 0.9, 0], 0.07)
      tube(pts, [s * 0.2, 1.45, 0], [s * 0.7, 1.45, 0], 0.03, 60)
      // Hand: wider than the forearm from x = 0.7.
      for (let x = 0.7; x <= 0.9; x += 0.004) for (let z = -0.05; z <= 0.05; z += 0.01) pts.push(s * x, 1.45, z)
    }
    const specs = fitHumanoid(new Float32Array(pts), { min: [-0.9, 0, -0.15], max: [0.9, 1.8, 0.15] })
    const wrist = specs.find((s) => s.name === 'Hand.L')!.head
    expect(wrist[0]).toBeGreaterThan(0.67)
    expect(wrist[0]).toBeLessThan(0.71)
  })
})

describe('bone naming for game engines', () => {
  it('renames to Mixamo/Unity and Unreal mannequin names', () => {
    expect(boneName('UpperArm.L', 'mixamo')).toBe('LeftArm')
    expect(boneName('Chest', 'mixamo')).toBe('Spine1')
    expect(boneName('Little2.R', 'mixamo')).toBe('RightHandPinky2')
    expect(boneName('Toes.L', 'mixamo')).toBe('LeftToeBase')
    expect(boneName('Hips', 'unreal')).toBe('pelvis')
    expect(boneName('UpperLeg.R', 'unreal')).toBe('thigh_r')
    expect(boneName('Thumb1.L', 'unreal')).toBe('thumb_01_l')
    expect(boneName('Custom', 'unreal')).toBe('Custom')
    expect(boneName('Hand.L', 'formax')).toBe('Hand.L')
  })

  it('keeps the hierarchy and stays mirrorable', () => {
    const specs = renameBones(humanoidSpecs({ min: [-0.9, 0, -0.2], max: [0.9, 1.8, 0.2] }, { fingers: true }), 'unreal')
    const names = new Set(specs.map((s) => s.name))
    for (const s of specs) if (s.parent) expect(names.has(s.parent)).toBe(true)
    expect(mirrorName('index_01_l')).toBe('index_01_r')
    expect(mirrorName('LeftHandIndex1')).toBe('RightHandIndex1')
  })
})
