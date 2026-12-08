import { describe, expect, it } from 'vitest'
import { buildBones, humanoidSpecs } from '@/geometry/rig/rig'
import { renameBones } from '@/geometry/rig/naming'
import { parsePoseJson, retargetMocap, type MocapFrame } from '@/geometry/rig/mocap-retarget'
import { quatFromEuler, type MotionBone, type Vec3 } from '@/geometry/rig/motions'
import { qmul, qrot, type Quat } from '@/geometry/rig/quat'

function skeleton(scheme: 'formax' | 'mixamo' = 'formax'): MotionBone[] {
  const box = { min: [-0.8, 0, -0.15] as Vec3, max: [0.8, 1.8, 0.15] as Vec3 }
  return buildBones(renameBones(humanoidSpecs(box), scheme)).map((b) => ({ id: b.name, name: b.name, parentId: b.parent, position: b.position, rotation: b.rotation, length: b.length }))
}

function direction(bones: MotionBone[], name: string, rot: Map<string, Vec3>): Vec3 {
  const byId = new Map(bones.map((b) => [b.id, b]))
  let q: Quat = [0, 0, 0, 1]
  for (let b = byId.get(name); b; b = b.parentId ? byId.get(b.parentId) : undefined) q = qmul(quatFromEuler(rot.get(b.id) ?? b.rotation), q)
  return qrot(q, [0, 1, 0])
}

/** An actor (x left, y up, z forward) with the arms down along the body and one knee raised forward. */
function actor(pelvisZ = 0): MocapFrame {
  return {
    pelvis: [0, 1, pelvisZ], neck: [0, 1.5, pelvisZ], head: [0, 1.7, pelvisZ], nose: [0, 1.65, pelvisZ + 0.1],
    hipL: [0.1, 1, pelvisZ], kneeL: [0.1, 1.2, pelvisZ + 0.4], ankleL: [0.1, 0.8, pelvisZ + 0.45], toeL: [0.1, 0.78, pelvisZ + 0.6],
    hipR: [-0.1, 1, pelvisZ], kneeR: [-0.1, 0.55, pelvisZ], ankleR: [-0.1, 0.1, pelvisZ], toeR: [-0.1, 0.05, pelvisZ + 0.15],
    shoulderL: [0.2, 1.45, pelvisZ], elbowL: [0.22, 1.15, pelvisZ], wristL: [0.23, 0.9, pelvisZ], handL: [0.23, 0.8, pelvisZ],
    shoulderR: [-0.2, 1.45, pelvisZ], elbowR: [-0.22, 1.15, pelvisZ], wristR: [-0.23, 0.9, pelvisZ], handR: [-0.23, 0.8, pelvisZ],
  }
}

const lastValues = (m: ReturnType<typeof retargetMocap>) => new Map([...m.rotation].map(([id, keys]) => [id, keys[keys.length - 1]!.value]))
const near = (a: Vec3, b: Vec3) => {
  const l = Math.hypot(...b)
  return a[0] * b[0] / l + a[1] * b[1] / l + a[2] * b[2] / l
}

describe('motion from video', () => {
  it('points every limb along the actor', () => {
    const bones = skeleton()
    const m = retargetMocap(bones, [actor()], { start: 1, fps: 24, sourceFps: 24 })
    const rot = lastValues(m)
    // Cosine between the bone and the actor's limb close to 1.
    expect(near(direction(bones, 'UpperArm.L', rot), [0.02, -0.3, 0])).toBeGreaterThan(0.99)
    expect(near(direction(bones, 'LowerArm.R', rot), [-0.01, -0.25, 0])).toBeGreaterThan(0.99)
    expect(near(direction(bones, 'UpperLeg.L', rot), [0, 0.2, 0.4])).toBeGreaterThan(0.99)
    expect(near(direction(bones, 'LowerLeg.L', rot), [0, -0.4, 0.05])).toBeGreaterThan(0.99)
    expect(near(direction(bones, 'UpperLeg.R', rot), [0, -0.45, 0])).toBeGreaterThan(0.99)
  })

  it('works with other bone names', () => {
    const bones = skeleton('mixamo')
    const rot = lastValues(retargetMocap(bones, [actor()], { start: 1, fps: 24, sourceFps: 24 }))
    expect(near(direction(bones, 'LeftArm', rot), [0.02, -0.3, 0])).toBeGreaterThan(0.99)
  })

  it('moves the hips with the actor, scaled to the rig, and maps video frames to the timeline', () => {
    const bones = skeleton()
    const frames = [actor(0), actor(0.5), actor(1)]
    const m = retargetMocap(bones, frames, { start: 10, fps: 24, sourceFps: 12 })
    const hips = m.position.get('Hips')!
    expect(hips.map((k) => k.frame)).toEqual([10, 12, 14])
    expect(m.end).toBe(14)
    // Forward is +Z for this rig: the hips move forward as the actor walks towards the camera.
    expect(hips[2]!.value[2] - hips[0]!.value[2]).toBeGreaterThan(0.3)
  })
})

describe('pose JSON from the engine', () => {
  it('keeps the known joints with finite coordinates and drops the rest', () => {
    const json = JSON.stringify({ fps: 25, frames: [{ pelvis: [0, 1, 0], elbowL: [1, 'x', 2], ghost: [0, 0, 0], kneeR: [0, 0.5, Infinity] }, null] })
    const out = parsePoseJson(new TextEncoder().encode(json))
    expect(out.fps).toBe(25)
    expect(out.frames).toEqual([{ pelvis: [0, 1, 0] }, {}])
  })
})
