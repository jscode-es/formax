import { describe, expect, it } from 'vitest'
import { bvhToClip, guessScale, parseBvh } from '@/io/importers/bvh'
import { qaxis, qmul, qrot, quatFromEuler, type Quat, type Vec3 } from '@/geometry/rig/quat'

const FILE = `HIERARCHY
ROOT Hips
{
  OFFSET 0 0 0
  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
  JOINT Spine
  {
    OFFSET 0 20 0
    CHANNELS 3 Zrotation Xrotation Yrotation
    JOINT Head
    {
      OFFSET 0 30 5
      CHANNELS 3 Zrotation Xrotation Yrotation
      End Site
      {
        OFFSET 0 15 0
      }
    }
  }
  JOINT LeftUpLeg
  {
    OFFSET 10 -5 0
    CHANNELS 3 Zrotation Xrotation Yrotation
    End Site
    {
      OFFSET 0 -45 0
    }
  }
}
MOTION
Frames: 3
Frame Time: 0.0333333
0 95 0 0 0 0 0 0 0 0 0 0 0 0 0
5 96 2 10 -20 30 15 25 -5 -30 10 40 20 -15 5
10 95 4 0 0 90 0 0 0 0 0 0 0 0 0
`

/** BVH forward kinematics: world positions of every joint (and end sites) at one frame. */
function bvhWorld(bvh: ReturnType<typeof parseBvh>, frame: number, scale: number) {
  const pos: Vec3[] = []
  const rot: Quat[] = []
  let c = 0
  bvh.joints.forEach((j, k) => {
    let q: Quat = [0, 0, 0, 1]
    const local: Vec3 = [...j.offset] as Vec3
    j.channels.forEach((ch, n) => {
      const v = bvh.data[frame * bvh.channelCount + c + n]!
      const axis = ch[0]!.toLowerCase()
      if (ch.toLowerCase().endsWith('rotation')) q = qmul(q, qaxis(axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1], (v * Math.PI) / 180))
      else local['xyz'.indexOf(axis)] = v
    })
    c += j.channels.length
    if (j.parent < 0) {
      pos[k] = [local[0] * scale, local[1] * scale, local[2] * scale]
      rot[k] = q
    } else {
      const d = qrot(rot[j.parent]!, [local[0] * scale, local[1] * scale, local[2] * scale])
      pos[k] = [pos[j.parent]![0] + d[0], pos[j.parent]![1] + d[1], pos[j.parent]![2] + d[2]]
      rot[k] = qmul(rot[j.parent]!, q)
    }
  })
  return { pos, rot }
}

describe('BVH motion capture', () => {
  it('parses joints, channels, end sites and frames', () => {
    const bvh = parseBvh(FILE)
    expect(bvh.joints.map((j) => j.name)).toEqual(['Hips', 'Spine', 'Head', 'LeftUpLeg'])
    expect(bvh.joints[2]!.end).toEqual([0, 15, 0])
    expect(bvh.channelCount).toBe(15)
    expect(bvh.frameCount).toBe(3)
    expect(guessScale(bvh)).toBe(0.01)
    expect(() => parseBvh('HIERARCHY ROOT x {')).toThrow()
  })

  it('converts to +Y bones whose pose matches the capture at every frame', () => {
    const bvh = parseBvh(FILE)
    const scale = 0.01
    const clip = bvhToClip(bvh, 30, scale)
    expect(clip.frames).toHaveLength(3)
    expect(clip.position[0]).not.toBeNull()
    expect(clip.position[1]).toBeNull()
    for (let f = 0; f < 3; f++) {
      const ref = bvhWorld(bvh, f, scale)
      // Our forward kinematics with the clip's keys.
      const pos: Vec3[] = []
      const rot: Quat[] = []
      clip.bones.forEach((b, k) => {
        const local = quatFromEuler(clip.rotation[k]![f]!)
        const lp = clip.position[k]?.[f] ?? b.rest.position
        if (b.parent < 0) {
          pos[k] = lp
          rot[k] = local
        } else {
          const d = qrot(rot[b.parent]!, lp)
          pos[k] = [pos[b.parent]![0] + d[0], pos[b.parent]![1] + d[1], pos[b.parent]![2] + d[2]]
          rot[k] = qmul(rot[b.parent]!, local)
        }
      })
      for (let k = 0; k < clip.bones.length; k++) for (let a = 0; a < 3; a++) expect(pos[k]![a]).toBeCloseTo(ref.pos[k]![a]!, 4)
      // The head bone points at its end site.
      const tip = qrot(rot[2]!, [0, clip.bones[2]!.length, 0])
      const end = qrot(ref.rot[2]!, [0, 15 * scale, 0])
      for (let a = 0; a < 3; a++) expect(tip[a]).toBeCloseTo(end[a]!, 4)
    }
    // Branching hips point up to the spine.
    expect(clip.bones[1]!.rest.position[1]).toBeCloseTo(0.2, 5)
  })
})
