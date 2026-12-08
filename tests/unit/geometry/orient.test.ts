import { describe, expect, it } from 'vitest'
import { humanoidFacing, quadrupedFacing, toFacingFrame } from '@/geometry/rig/orient'
import type { Box } from '@/geometry/rig/rig'

/** Stick figure facing +Z: T-pose arms along X, flat chest, feet pointing forward. */
function figure(): Float32Array {
  const pts: number[] = []
  const line = (a: number[], b: number[]) => {
    for (let i = 0; i <= 60; i++) {
      const t = i / 60
      pts.push(a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t)
    }
  }
  for (let k = -3; k <= 3; k++) line([k * 0.05, 0.9, -0.08], [k * 0.05, 1.55, 0.08]) // torso
  line([0, 1.55, 0], [0, 1.8, 0]) // head
  for (const s of [1, -1]) {
    line([s * 0.1, 0.1, 0], [s * 0.1, 0.9, 0]) // leg
    line([s * 0.1, 0.1, -0.03], [s * 0.1, 0.01, 0.16]) // foot, toes forward
    line([s * 0.18, 1.45, 0], [s * 0.8, 1.45, 0]) // arm
  }
  return new Float32Array(pts)
}

function boxOf(p: Float32Array): Box {
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i += 3) for (let a = 0; a < 3; a++) (min[a] = Math.min(min[a]!, p[i + a]!)), (max[a] = Math.max(max[a]!, p[i + a]!))
  return { min, max }
}

/** The figure turned by `yaw` about Y (three.js convention: +Z goes to (sin yaw, 0, cos yaw)). */
function turned(yaw: number): Float32Array {
  return toFacingFrame(figure(), [0, 0, 0], -yaw)
}

describe('humanoid facing', () => {
  it.each([0, Math.PI / 2, Math.PI, -Math.PI / 2])('finds the front of a figure turned by %s', (yaw) => {
    const p = turned(yaw)
    const f = humanoidFacing(p, boxOf(p))
    expect(f.sure).toBe(true)
    expect(Math.cos(f.yaw)).toBeCloseTo(Math.cos(yaw), 6)
    expect(Math.sin(f.yaw)).toBeCloseTo(Math.sin(yaw), 6)
  })

  it('brings a turned figure back to facing +Z', () => {
    const p = turned(Math.PI / 2)
    const f = humanoidFacing(p, boxOf(p))
    const back = toFacingFrame(p, [0, 0, 0], f.yaw)
    const again = humanoidFacing(back, boxOf(back))
    expect(Math.abs(again.yaw)).toBeLessThan(1e-9)
  })
})

/** Point "dog" facing +Z: trunk along Z, legs, neck and head up in front, tail behind. */
function dog(): Float32Array {
  const pts: number[] = []
  const line = (a: number[], b: number[]) => {
    for (let i = 0; i <= 50; i++) {
      const t = i / 50
      pts.push(a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t)
    }
  }
  for (const x of [-0.1, 0, 0.1]) for (const y of [0.5, 0.7]) line([x, y, 0.15], [x, y, 0.75]) // trunk
  for (const x of [0.12, -0.12]) for (const z of [0.25, 0.65]) line([x, 0.5, z], [x, 0, z]) // legs
  line([0, 0.7, 0.75], [0, 0.9, 0.9]) // neck
  line([-0.05, 0.95, 0.85], [0.05, 0.95, 1.0]) // head
  line([0, 0.62, 0.15], [0, 0.55, 0]) // tail
  return new Float32Array(pts)
}

describe('quadruped facing', () => {
  it.each([0, Math.PI / 2, Math.PI, -Math.PI / 2])('finds the head of a quadruped turned by %s', (yaw) => {
    const p = toFacingFrame(dog(), [0, 0, 0], -yaw)
    const f = quadrupedFacing(p, boxOf(p))
    expect(f.sure).toBe(true)
    expect(Math.cos(f.yaw)).toBeCloseTo(Math.cos(yaw), 6)
    expect(Math.sin(f.yaw)).toBeCloseTo(Math.sin(yaw), 6)
  })
})
