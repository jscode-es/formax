/**
 * Skeleton math (B11), pure TS. A bone points along its local +Y (like Blender): it starts at
 * its node's origin and is `length` long. Bones are built from head/tail points in armature
 * space and stored as local transforms relative to their parent bone.
 */
import { composeTRS, invert, multiply, type Mat4 } from '../mesh/transform'
import { templateHand } from './hand'

export type V3 = [number, number, number]

export interface BoneSpec {
  name: string
  parent: string | null
  head: V3
  tail: V3
}

export interface BuiltBone {
  name: string
  parent: string | null
  position: V3
  rotation: V3
  length: number
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const len = (a: V3) => Math.hypot(a[0], a[1], a[2])

/** Euler XYZ of the rotation part of `m` (Three.js setFromRotationMatrix, order XYZ). */
export function eulerXYZ(m: Mat4): V3 {
  const m11 = m[0]!, m12 = m[4]!, m13 = m[8]!
  const m22 = m[5]!, m23 = m[9]!
  const m32 = m[6]!, m33 = m[10]!
  const y = Math.asin(Math.max(-1, Math.min(1, m13)))
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), y, Math.atan2(-m12, m11)]
  return [Math.atan2(m32, m22), y, 0]
}

/** World matrix of a bone from head to tail: origin at head, +Y towards the tail (shortest turn). */
export function boneMatrix(head: V3, tail: V3): Mat4 {
  const d = sub(tail, head)
  const l = len(d) || 1
  const dir: V3 = [d[0] / l, d[1] / l, d[2] / l]
  // Rotation taking +Y to dir (Rodrigues); opposite direction turns around X.
  let ax: V3 = [dir[2], 0, -dir[0]] // Y × dir
  let s = len(ax)
  const c = dir[1]
  if (s < 1e-9) ax = [1, 0, 0]
  else ax = [ax[0] / s, ax[1] / s, ax[2] / s]
  if (s < 1e-9) s = 0
  const angle = s < 1e-9 ? (c > 0 ? 0 : Math.PI) : Math.atan2(s, c)
  const [x, y, z] = ax
  const cs = Math.cos(angle), sn = Math.sin(angle), t = 1 - cs
  const m = new Float64Array(16)
  m[0] = t * x * x + cs
  m[1] = t * x * y + sn * z
  m[2] = t * x * z - sn * y
  m[4] = t * x * y - sn * z
  m[5] = t * y * y + cs
  m[6] = t * y * z + sn * x
  m[8] = t * x * z + sn * y
  m[9] = t * y * z - sn * x
  m[10] = t * z * z + cs
  m[12] = head[0]
  m[13] = head[1]
  m[14] = head[2]
  m[15] = 1
  return m
}

/** Local position/rotation of bones from their head/tail in armature space (parents first). */
export function buildBones(specs: readonly BoneSpec[]): BuiltBone[] {
  const world = new Map<string, Mat4>()
  const out: BuiltBone[] = []
  for (const b of specs) {
    const w = boneMatrix(b.head, b.tail)
    world.set(b.name, w)
    const pw = b.parent ? world.get(b.parent) : undefined
    const local = pw ? multiply(invert(pw)!, w) : w
    out.push({ name: b.name, parent: b.parent, position: [local[12]!, local[13]!, local[14]!], rotation: eulerXYZ(local), length: len(sub(b.tail, b.head)) })
  }
  return out
}

/** Armature-space matrix of each bone from local transforms (inverse of buildBones). */
export function boneWorlds(bones: readonly { name: string; parent: string | null; position: V3; rotation: V3 }[]): Map<string, Mat4> {
  const out = new Map<string, Mat4>()
  for (const b of bones) {
    const local = composeTRS({ position: b.position, rotation: b.rotation, scale: [1, 1, 1] })
    const pw = b.parent ? out.get(b.parent) : undefined
    out.set(b.name, pw ? multiply(pw, local) : local)
  }
  return out
}

export interface Box {
  min: V3
  max: V3
}

/**
 * Humanoid skeleton fitted to a character's bounds (Y up, facing +Z, feet at min Y): hips,
 * spine, chest, neck, head, and per side shoulder, arm, forearm, hand, thigh, shin, foot and
 * toes; with `fingers`, three bones per finger and thumb (the Unity/Unreal humanoid hand).
 * Arms follow a T-pose when the model is wider than 0.6× its height, else hang by the sides.
 * Left side (".L") is +X: the character's left when it faces +Z.
 */
export interface HumanoidOptions {
  fingers?: boolean
}

export function humanoidSpecs(box: Box, options: HumanoidOptions = {}): BoneSpec[] {
  const h = box.max[1] - box.min[1]
  const w = box.max[0] - box.min[0]
  const cx = (box.min[0] + box.max[0]) / 2
  const cz = (box.min[2] + box.max[2]) / 2
  const y0 = box.min[1]
  const P = (x: number, fy: number, z = 0): V3 => [cx + x * h, y0 + fy * h, cz + z * h]
  const specs: BoneSpec[] = [
    { name: 'Hips', parent: null, head: P(0, 0.5), tail: P(0, 0.62) },
    { name: 'Spine', parent: 'Hips', head: P(0, 0.62), tail: P(0, 0.73) },
    { name: 'Chest', parent: 'Spine', head: P(0, 0.73), tail: P(0, 0.84) },
    { name: 'Neck', parent: 'Chest', head: P(0, 0.84), tail: P(0, 0.88) },
    { name: 'Head', parent: 'Neck', head: P(0, 0.88), tail: P(0, 1) },
  ]
  const tpose = w > 0.6 * h
  for (const [side, sx] of [['L', 1], ['R', -1]] as const) {
    const reach = Math.max(0.3, w / 2 / h) // half span in heights
    const shoulder = P(sx * 0.12, 0.82)
    const arm = tpose
      ? { elbow: P(sx * (0.12 + (reach - 0.12) * 0.45), 0.82), wrist: P(sx * (0.12 + (reach - 0.12) * 0.85), 0.82), tip: P(sx * reach, 0.82) }
      : { elbow: P(sx * 0.15, 0.62), wrist: P(sx * 0.17, 0.46), tip: P(sx * 0.18, 0.38) }
    specs.push(
      { name: `Shoulder.${side}`, parent: 'Chest', head: P(sx * 0.02, 0.82), tail: shoulder },
      { name: `UpperArm.${side}`, parent: `Shoulder.${side}`, head: shoulder, tail: arm.elbow },
      { name: `LowerArm.${side}`, parent: `UpperArm.${side}`, head: arm.elbow, tail: arm.wrist },
      { name: `Hand.${side}`, parent: `LowerArm.${side}`, head: arm.wrist, tail: arm.tip },
      { name: `UpperLeg.${side}`, parent: 'Hips', head: P(sx * 0.09, 0.5), tail: P(sx * 0.09, 0.27) },
      { name: `LowerLeg.${side}`, parent: `UpperLeg.${side}`, head: P(sx * 0.09, 0.27), tail: P(sx * 0.09, 0.05) },
      { name: `Foot.${side}`, parent: `LowerLeg.${side}`, head: P(sx * 0.09, 0.05), tail: P(sx * 0.09, 0.015, 0.055) },
      { name: `Toes.${side}`, parent: `Foot.${side}`, head: P(sx * 0.09, 0.015, 0.055), tail: P(sx * 0.09, 0.01, 0.09) },
    )
  }
  if (options.fingers) addFingers(specs, (side) => templateHand(...handEnds(specs, side), side))
  return specs
}

const handEnds = (specs: BoneSpec[], side: 'L' | 'R'): [V3, V3] => {
  const hand = specs.find((s) => s.name === `Hand.${side}`)!
  return [hand.head, hand.tail]
}

/** Replaces the hand bone's end with the knuckles and appends the finger chains. */
export function addFingers(specs: BoneSpec[], hand: (side: 'L' | 'R') => { knuckle: V3; specs: BoneSpec[] }): void {
  for (const side of ['L', 'R'] as const) {
    const fit = hand(side)
    specs.find((s) => s.name === `Hand.${side}`)!.tail = fit.knuckle
    specs.push(...fit.specs)
  }
}

/** Mirror of a bone name across X (".L" ↔ ".R", also "_l"/"Left" forms), or null. */
export function mirrorName(name: string): string | null {
  const pairs: [RegExp, string][] = [
    [/\.L$/, '.R'], [/\.R$/, '.L'], [/_l$/, '_r'], [/_r$/, '_l'], [/Left/, 'Right'], [/Right/, 'Left'],
  ]
  for (const [re, rep] of pairs) if (re.test(name)) return name.replace(re, rep)
  return null
}
