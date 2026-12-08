import { describe, expect, it } from 'vitest'
import { buildBones, humanoidSpecs } from '@/geometry/rig/rig'
import { renameBones } from '@/geometry/rig/naming'
import { eulerFromQuat, generateMotion, parseMotionPrompt, quatFromEuler, type MotionBone, type Vec3 } from '@/geometry/rig/motions'

type Quat = [number, number, number, number]
const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
const qrot = (q: Quat, v: Vec3): Vec3 => {
  const r = qmul(qmul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]])
  return [r[0], r[1], r[2]]
}

function skeleton(tpose: boolean, scheme: 'formax' | 'mixamo' = 'formax'): MotionBone[] {
  const box = { min: [-(tpose ? 0.8 : 0.25), 0, -0.15] as Vec3, max: [tpose ? 0.8 : 0.25, 1.8, 0.15] as Vec3 }
  return buildBones(renameBones(humanoidSpecs(box), scheme)).map((b) => ({ id: b.name, name: b.name, parentId: b.parent, position: b.position, rotation: b.rotation, length: b.length }))
}

/** World direction of a bone's +Y with some local rotations overridden. */
function direction(bones: MotionBone[], name: string, rot: Map<string, Vec3>): Vec3 {
  const byId = new Map(bones.map((b) => [b.id, b]))
  let q: Quat = [0, 0, 0, 1]
  for (let b = byId.get(name); b; b = b.parentId ? byId.get(b.parentId) : undefined) q = qmul(quatFromEuler(rot.get(b.id) ?? b.rotation), q)
  return qrot(q, [0, 1, 0])
}

const at = (keys: Map<string, { frame: number; value: Vec3 }[]>, frame: number) => {
  const m = new Map<string, Vec3>()
  for (const [id, list] of keys) {
    const k = list.find((x) => x.frame === frame)
    if (k) m.set(id, k.value)
  }
  return m
}
const angleFromDown = (d: Vec3) => (Math.acos(-d[1] / Math.hypot(...d)) * 180) / Math.PI

describe('procedural motions', () => {
  it('converts Euler XYZ and quaternions both ways', () => {
    const e: Vec3 = [0.3, -0.7, 1.2]
    eulerFromQuat(quatFromEuler(e)).forEach((v, i) => expect(v).toBeCloseTo(e[i]!, 5))
  })

  it('lowers T-pose arms to about 12° off straight down when idle, with any naming', () => {
    for (const scheme of ['formax', 'mixamo'] as const) {
      const bones = skeleton(true, scheme)
      const arm = scheme === 'formax' ? 'UpperArm.L' : 'LeftArm'
      expect(angleFromDown(direction(bones, arm, new Map()))).toBeGreaterThan(70)
      const m = generateMotion(bones, { kind: 'idle', start: 1, fps: 24, seconds: 4 })
      expect(angleFromDown(direction(bones, arm, at(m.rotation, 1)))).toBeCloseTo(12, 0)
    }
  })

  it('walks: the left leg goes forward on the first quarter while the left arm goes back', () => {
    const bones = skeleton(false)
    const m = generateMotion(bones, { kind: 'walk', start: 1, fps: 24, seconds: 2.2 })
    const cycle = Math.round(1.1 * 24)
    const quarter = 1 + Math.round(cycle / 4)
    const keyed = [...m.rotation.get('UpperLeg.L')!.map((k) => k.frame)]
    const frame = keyed.reduce((best, f) => (Math.abs(f - quarter) < Math.abs(best - quarter) ? f : best))
    const rot = at(m.rotation, frame)
    expect(direction(bones, 'UpperLeg.L', rot)[2]).toBeGreaterThan(0.2) // forward is +Z
    expect(direction(bones, 'UpperLeg.R', rot)[2]).toBeLessThan(-0.2)
    expect(direction(bones, 'UpperArm.L', rot)[2]).toBeLessThan(0)
    // Loops: the last key repeats the first.
    const keys = m.rotation.get('UpperLeg.L')!
    keys[0]!.value.forEach((v, i) => expect(keys[keys.length - 1]!.value[i]).toBeCloseTo(v, 5))
    expect(m.position.get('Hips')).toBeDefined()
  })

  it('jumps: the hips go down, then up, and land back at rest', () => {
    const bones = skeleton(false)
    const hips = bones.find((b) => b.id === 'Hips')!
    const m = generateMotion(bones, { kind: 'jump', start: 10, fps: 24, seconds: 1.2 })
    const ys = m.position.get('Hips')!.map((k) => k.value[1])
    expect(Math.min(...ys)).toBeLessThan(hips.position[1] - 0.1)
    expect(Math.max(...ys)).toBeGreaterThan(hips.position[1] + 0.1)
    expect(ys[ys.length - 1]).toBeCloseTo(hips.position[1], 5)
    expect(m.end).toBe(10 + Math.round(1.2 * 24))
  })

  it('reads motion requests in Spanish and English', () => {
    expect(parseMotionPrompt('que ande rápido durante 4 segundos')).toEqual({ kind: 'walk', speed: 1.4, amount: 1, seconds: 4 })
    expect(parseMotionPrompt('Correr')?.kind).toBe('run')
    expect(parseMotionPrompt('wave hello slowly')).toEqual({ kind: 'wave', speed: 0.7, amount: 1, seconds: null })
    expect(parseMotionPrompt('saltar exagerado')?.amount).toBe(1.4)
    expect(parseMotionPrompt('bailar 2,5 s')?.seconds).toBe(2.5)
    expect(parseMotionPrompt('make it purple')).toBeNull()
  })
})

describe('motion keys are continuous', () => {
  it('no bone component jumps between consecutive keys (no spin between keys)', () => {
    for (const kind of ['walk', 'run', 'idle'] as const) {
      for (const tpose of [false, true]) {
        const r = generateMotion(skeleton(tpose), { kind, start: 1, fps: 24, seconds: 2 })
        for (const [id, list] of r.rotation) {
          for (let i = 1; i < list.length; i++) {
            const a = list[i - 1]!.value, b = list[i]!.value
            const jump = Math.max(...[0, 1, 2].map((k) => Math.abs(b[k]! - a[k]!)))
            expect(jump, `${kind} ${tpose ? 'T' : 'A'} ${id} key ${i}`).toBeLessThan(1.2)
          }
        }
      }
    }
  })
})
