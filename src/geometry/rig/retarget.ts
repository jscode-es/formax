/**
 * Retargeting (B12.3): moves a captured clip onto another humanoid skeleton. Bones are matched by
 * body part (ForMax, Mixamo or Unreal names, see naming.ts); each matched bone copies the source
 * bone's rotation away from its rest pose, in world space, so skeletons with different rest
 * orientations or proportions still move alike. The hips travel scaled by leg length. Pure TS.
 */
import { canonicalBoneName } from './naming'
import { eulerFromQuat, IDENTITY, qinv, qmul, qrot, quatFromEuler, unwrapEuler, type Quat, type Vec3 } from './quat'

export interface RigBone {
  name: string
  /** Index of the parent in the same list (-1: root). Parents come before children. */
  parent: number
  length: number
  rest: { position: Vec3; rotation: Vec3 }
}

export interface Clip {
  bones: readonly RigBone[]
  frames: readonly number[]
  rotation: readonly (readonly Vec3[])[]
  position: readonly (readonly Vec3[] | null)[]
}

export interface RetargetResult {
  /** Same frames as the source; per target bone index, keys or null (not driven). */
  rotation: (Vec3[] | null)[]
  position: (Vec3[] | null)[]
  /** Body parts matched. */
  matched: number
}

function restWorld(bones: readonly RigBone[]): Quat[] {
  const w: Quat[] = []
  bones.forEach((b, k) => (w[k] = qmul(b.parent >= 0 ? w[b.parent]! : IDENTITY, quatFromEuler(b.rest.rotation))))
  return w
}

const legLength = (bones: readonly RigBone[]) => {
  let sum = 0
  for (const part of ['UpperLeg.L', 'LowerLeg.L']) {
    const b = bones.find((x) => canonicalBoneName(x.name) === part)
    if (b) sum += b.length
  }
  return sum
}

export function retarget(source: Clip, target: readonly RigBone[]): RetargetResult {
  const srcByPart = new Map<string, number>()
  source.bones.forEach((b, k) => {
    const part = canonicalBoneName(b.name)
    if (part && !srcByPart.has(part)) srcByPart.set(part, k)
  })
  const map = target.map((b) => {
    const part = canonicalBoneName(b.name)
    return part ? (srcByPart.get(part) ?? -1) : -1
  })
  const matched = map.filter((m) => m >= 0).length
  const srcRest = restWorld(source.bones)
  const tgtRest = restWorld(target)
  const rotation: (Vec3[] | null)[] = target.map((_, k) => (map[k]! >= 0 ? [] : null))
  const hipsT = target.findIndex((b) => canonicalBoneName(b.name) === 'Hips')
  const hipsS = srcByPart.get('Hips') ?? -1
  const position: (Vec3[] | null)[] = target.map((_, k) => (k === hipsT && hipsS >= 0 && source.position[hipsS] ? [] : null))
  const ratio = legLength(source.bones) > 0 && legLength(target) > 0 ? legLength(target) / legLength(source.bones) : 1

  for (let f = 0; f < source.frames.length; f++) {
    // Source pose in world (armature) space.
    const ws: Quat[] = []
    source.bones.forEach((b, k) => (ws[k] = qmul(b.parent >= 0 ? ws[b.parent]! : IDENTITY, quatFromEuler(source.rotation[k]![f]!))))
    const wt: Quat[] = []
    target.forEach((b, k) => {
      const parent = b.parent >= 0 ? wt[b.parent]! : IDENTITY
      const s = map[k]!
      if (s < 0) {
        wt[k] = qmul(parent, quatFromEuler(b.rest.rotation))
        return
      }
      // World turn of the source bone away from its rest, applied to the target's rest.
      wt[k] = qmul(qmul(ws[s]!, qinv(srcRest[s]!)), tgtRest[k]!)
      const local = qmul(qinv(parent), wt[k]!)
      const list = rotation[k]!
      list.push(unwrapEuler(eulerFromQuat(local), list.length ? list[list.length - 1]! : null))
    })
    if (hipsT >= 0 && position[hipsT]) {
      const sp = source.position[hipsS]!
      const d = sub(sp[f]!, source.bones[hipsS]!.rest.position)
      // The source hips' parent frame may be turned: offsets go through world space.
      const parentS = source.bones[hipsS]!.parent
      const world = parentS >= 0 ? qrot(ws[parentS]!, d) : d
      const parentT = target[hipsT]!.parent
      const local = parentT >= 0 ? qrot(qinv(wt[parentT]!), world) : world
      const rest = target[hipsT]!.rest.position
      position[hipsT]!.push([rest[0] + local[0] * ratio, rest[1] + local[1] * ratio, rest[2] + local[2] * ratio])
    }
  }
  return { rotation, position, matched }
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
