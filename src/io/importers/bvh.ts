/**
 * BVH motion capture (B12.3): parser and conversion to ForMax bones + keyframes. Pure TS.
 *
 * BVH joints have no rest orientation: every joint's frame is the world's at rest, offsets go to
 * the children and each frame gives per-joint rotations in the order its CHANNELS list. ForMax
 * bones point along local +Y, so each bone gets a rest turn R0 (+Y → towards its child) and a
 * frame rotation Q becomes the local rotation R0(parent)⁻¹ · Q · R0.
 */
import { eulerFromQuat, IDENTITY, qaxis, qfromTo, qinv, qmul, qrot, unwrapEuler, type Quat, type Vec3 } from '@/geometry/rig/quat'

export interface BvhJoint {
  name: string
  parent: number
  offset: Vec3
  channels: string[]
  /** Offset of the End Site, for leaf joints. */
  end: Vec3 | null
  children: number[]
}

export interface Bvh {
  joints: BvhJoint[]
  frameCount: number
  frameTime: number
  /** frameCount × channel count values, in joint order. */
  data: Float32Array
  channelCount: number
}

export function parseBvh(text: string): Bvh {
  const tokens = text.split(/\s+/).filter(Boolean)
  let i = 0
  const next = () => {
    if (i >= tokens.length) throw new Error('BVH: unexpected end of file')
    return tokens[i++]!
  }
  const expect = (t: string) => {
    const got = next()
    if (got.toUpperCase() !== t) throw new Error(`BVH: expected ${t}, found ${got}`)
  }
  const num = () => {
    const v = Number(next())
    if (!Number.isFinite(v)) throw new Error('BVH: bad number')
    return v
  }
  expect('HIERARCHY')
  const joints: BvhJoint[] = []
  let channelCount = 0
  const readJoint = (parent: number): void => {
    const name = next()
    expect('{')
    const index = joints.length
    const joint: BvhJoint = { name, parent, offset: [0, 0, 0], channels: [], end: null, children: [] }
    joints.push(joint)
    if (parent >= 0) joints[parent]!.children.push(index)
    for (;;) {
      const t = next()
      const u = t.toUpperCase()
      if (u === 'OFFSET') joint.offset = [num(), num(), num()]
      else if (u === 'CHANNELS') {
        const n = num()
        for (let k = 0; k < n; k++) joint.channels.push(next())
        channelCount += n
      } else if (u === 'JOINT') readJoint(index)
      else if (u === 'END') {
        next() // "Site"
        expect('{')
        expect('OFFSET')
        joint.end = [num(), num(), num()]
        expect('}')
      } else if (u === '}') return
      else throw new Error(`BVH: unexpected "${t}"`)
    }
  }
  expect('ROOT')
  readJoint(-1)
  while (i < tokens.length && tokens[i]!.toUpperCase() === 'ROOT') {
    i++
    readJoint(-1)
  }
  expect('MOTION')
  expect('FRAMES:')
  const frameCount = Math.max(0, Math.floor(num()))
  expect('FRAME')
  expect('TIME:')
  const frameTime = num()
  const data = new Float32Array(frameCount * channelCount)
  for (let k = 0; k < data.length; k++) data[k] = num()
  if (!joints.length) throw new Error('BVH: no joints')
  return { joints, frameCount, frameTime: frameTime > 0 ? frameTime : 1 / 30, data, channelCount }
}

export interface MocapBone {
  name: string
  /** Index of the parent bone (-1: under the armature). */
  parent: number
  length: number
  rest: { position: Vec3; rotation: Vec3 }
}

export interface MocapClip {
  bones: MocapBone[]
  /** Scene frames (from 0) of each key and the values per bone. */
  frames: number[]
  rotation: Vec3[][]
  /** Positions of bones with position channels (usually only the root). */
  position: (Vec3[] | null)[]
  /** Scale applied to the file's units. */
  scale: number
}

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v)
  return l > 0 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 1, 0]
}

/** Metres per file unit, guessed from the skeleton's height (most BVH files use cm). */
export function guessScale(bvh: Bvh): number {
  const world: Vec3[] = []
  let lo = Infinity, hi = -Infinity
  bvh.joints.forEach((j, k) => {
    const p = j.parent >= 0 ? world[j.parent]! : ([0, 0, 0] as Vec3)
    world[k] = [p[0] + j.offset[0], p[1] + j.offset[1], p[2] + j.offset[2]]
    lo = Math.min(lo, world[k]![1])
    hi = Math.max(hi, world[k]![1])
  })
  const h = hi - lo
  if (h > 30) return 0.01 // centimetres
  if (h > 3) return 0.0254 // inches
  return 1
}

/**
 * Bones and keys for a BVH at `fps` scene frames per second (one key per scene frame the file
 * covers; Euler angles unwrapped so linear interpolation never spins).
 */
export function bvhToClip(bvh: Bvh, fps: number, scale = guessScale(bvh)): MocapClip {
  const J = bvh.joints
  // Rest turn per joint: +Y towards its main child (the one most "up" for branching joints).
  const r0: Quat[] = J.map((j) => {
    const target = j.children.length
      ? J[j.children.reduce((best, c) => (j.children.length > 1 && J[c]!.offset[1] > J[best]!.offset[1] ? c : best), j.children[0]!)]!.offset
      : j.end
    if (!target || Math.hypot(...target) < 1e-9) return IDENTITY
    return qfromTo([0, 1, 0], norm(target))
  })
  const length = (j: BvhJoint) => {
    const target = j.children.length ? J[j.children[0]!]!.offset : j.end
    const l = target ? Math.hypot(...target) * scale : 0
    return l > 0 ? l : 0.05
  }
  const parentTurn = (k: number) => (J[k]!.parent >= 0 ? r0[J[k]!.parent]! : IDENTITY)
  const bones: MocapBone[] = J.map((j, k) => {
    const p0 = qinv(parentTurn(k))
    const pos = qrot(p0, [j.offset[0] * scale, j.offset[1] * scale, j.offset[2] * scale])
    return { name: j.name, parent: j.parent, length: length(j), rest: { position: pos, rotation: eulerFromQuat(qmul(p0, r0[k]!)) } }
  })

  // Channel offsets per joint.
  const firstChannel: number[] = []
  let c = 0
  for (const j of J) {
    firstChannel.push(c)
    c += j.channels.length
  }
  const duration = bvh.frameCount * bvh.frameTime
  const sceneFrames = Math.max(1, Math.round(duration * fps))
  const frames: number[] = []
  const rotation: Vec3[][] = J.map(() => [])
  const position: (Vec3[] | null)[] = J.map((j) => (j.channels.some((ch) => /position$/i.test(ch)) ? [] : null))
  for (let f = 0; f < sceneFrames && bvh.frameCount; f++) {
    const src = Math.min(bvh.frameCount - 1, Math.round((f / fps) / bvh.frameTime))
    frames.push(f)
    const row = src * bvh.channelCount
    J.forEach((j, k) => {
      let q: Quat = IDENTITY
      const pos: Vec3 = [...j.offset] as Vec3
      j.channels.forEach((ch, n) => {
        const v = bvh.data[row + firstChannel[k]! + n]!
        const u = ch.toLowerCase()
        if (u === 'xrotation') q = qmul(q, qaxis([1, 0, 0], (v * Math.PI) / 180))
        else if (u === 'yrotation') q = qmul(q, qaxis([0, 1, 0], (v * Math.PI) / 180))
        else if (u === 'zrotation') q = qmul(q, qaxis([0, 0, 1], (v * Math.PI) / 180))
        else if (u === 'xposition') pos[0] = v
        else if (u === 'yposition') pos[1] = v
        else if (u === 'zposition') pos[2] = v
      })
      const p0 = qinv(parentTurn(k))
      const prev = rotation[k]!.length ? rotation[k]![rotation[k]!.length - 1]! : null
      rotation[k]!.push(unwrapEuler(eulerFromQuat(qmul(qmul(p0, q), r0[k]!)), prev))
      position[k]?.push(qrot(p0, [pos[0] * scale, pos[1] * scale, pos[2] * scale]))
    })
  }
  return { bones, frames, rotation, position, scale }
}
