/**
 * Motion from video (B12.3): joint positions per frame (from a 3D pose estimator) become bone
 * rotations of a humanoid armature. Pure TS.
 *
 * Joints come in the actor's own axes: +X to the actor's left, +Y up, +Z forward (towards the
 * camera for an actor facing it), in metres. They are mapped onto the rig's character axes, so
 * the armature can face any way and use any of the naming schemes.
 *
 * Per frame, bones are solved from the root down: the hips take the full orientation of the
 * pelvis (left-right line and spine direction); every other bone swings its rest direction onto
 * the direction between its two joints (no twist, which positions alone cannot tell). The hips
 * also move with the pelvis, scaled from the actor's legs to the rig's.
 */
import { characterFrame, continuousEuler, type MotionBone, type MotionKey, type MotionResult } from './motions'
import { canonicalBoneName } from './naming'
import { eulerFromQuat, IDENTITY, qfromTo, qinv, qmul, qrot, quatFromEuler, type Quat, type Vec3 } from './quat'

export const MOCAP_JOINTS = [
  'pelvis', 'neck', 'head', 'nose',
  'hipL', 'kneeL', 'ankleL', 'toeL', 'hipR', 'kneeR', 'ankleR', 'toeR',
  'shoulderL', 'elbowL', 'wristL', 'handL', 'shoulderR', 'elbowR', 'wristR', 'handR',
] as const
export type MocapJoint = (typeof MOCAP_JOINTS)[number]
export type MocapFrame = Partial<Record<MocapJoint, Vec3>>

/** Canonical bone → the joints its direction runs between. */
const BONE_JOINTS: [string, MocapJoint, MocapJoint][] = [
  ['Spine', 'pelvis', 'neck'],
  ['Chest', 'pelvis', 'neck'],
  ['Neck', 'neck', 'head'],
  ['Head', 'neck', 'head'],
  ['Shoulder.L', 'neck', 'shoulderL'],
  ['UpperArm.L', 'shoulderL', 'elbowL'],
  ['LowerArm.L', 'elbowL', 'wristL'],
  ['Hand.L', 'wristL', 'handL'],
  ['Shoulder.R', 'neck', 'shoulderR'],
  ['UpperArm.R', 'shoulderR', 'elbowR'],
  ['LowerArm.R', 'elbowR', 'wristR'],
  ['Hand.R', 'wristR', 'handR'],
  ['UpperLeg.L', 'hipL', 'kneeL'],
  ['LowerLeg.L', 'kneeL', 'ankleL'],
  ['Foot.L', 'ankleL', 'toeL'],
  ['UpperLeg.R', 'hipR', 'kneeR'],
  ['LowerLeg.R', 'kneeR', 'ankleR'],
  ['Foot.R', 'ankleR', 'toeR'],
]

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const len = (v: Vec3) => Math.hypot(v[0], v[1], v[2])
const norm = (v: Vec3): Vec3 => {
  const l = len(v) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Rotation whose columns are an orthonormal basis (x, y, z). */
function quatFromBasis(x: Vec3, y: Vec3, z: Vec3): Quat {
  const m00 = x[0], m01 = y[0], m02 = z[0], m10 = x[1], m11 = y[1], m12 = z[1], m20 = x[2], m21 = y[2], m22 = z[2]
  const tr = m00 + m11 + m22
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2
    return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]
  }
  if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2
    return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]
  }
  if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2
    return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]
  }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2
  return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]
}

/** Orthonormal frame from a side and an up direction (side kept perpendicular to up). */
function frameFrom(side: Vec3, up: Vec3): Quat {
  const u = norm(up)
  const s = norm(sub(side, [u[0] * dot(side, u), u[1] * dot(side, u), u[2] * dot(side, u)]))
  return quatFromBasis(s, u, cross(s, u))
}

export interface RetargetOptions {
  /** Timeline frame of the first video frame, the project's fps and the video's. */
  start: number
  fps: number
  sourceFps: number
  /** Move the hips with the actor (default true). */
  rootMotion?: boolean
}

/** Keyframes on the armature's bones that follow the actor in `frames`. */
export function retargetMocap(bones: readonly MotionBone[], frames: readonly MocapFrame[], opts: RetargetOptions): MotionResult {
  const byId = new Map(bones.map((b) => [b.id, b]))
  const byName = new Map<string, string>()
  for (const b of bones) {
    const c = canonicalBoneName(b.name)
    if (c && !byName.has(c)) byName.set(c, b.id)
  }
  // Rest transforms in armature space.
  const rest = new Map<string, { pos: Vec3; rot: Quat }>()
  const solveRest = (id: string): { pos: Vec3; rot: Quat } => {
    const hit = rest.get(id)
    if (hit) return hit
    const b = byId.get(id)!
    const local = quatFromEuler(b.rotation)
    const parent = b.parentId && byId.has(b.parentId) ? solveRest(b.parentId) : null
    const w = parent
      ? { pos: ((p) => [parent.pos[0] + p[0], parent.pos[1] + p[1], parent.pos[2] + p[2]] as Vec3)(qrot(parent.rot, b.position)), rot: qmul(parent.rot, local) }
      : { pos: b.position, rot: local }
    rest.set(id, w)
    return w
  }
  for (const b of bones) solveRest(b.id)
  const axes = characterFrame(rest, byName)
  // Actor axes (x left, y up, z forward) → rig armature space.
  const toRig = (v: Vec3): Vec3 => [0, 1, 2].map((k) => axes.s[k]! * v[0] + axes.u[k]! * v[1] + axes.f[k]! * v[2]) as Vec3
  const restFrame = frameFrom(axes.s, axes.u)

  // Bones in hierarchy order (parents first).
  const order: string[] = []
  const seen = new Set<string>()
  const visit = (id: string) => {
    if (seen.has(id)) return
    const p = byId.get(id)!.parentId
    if (p && byId.has(p)) visit(p)
    seen.add(id)
    order.push(id)
  }
  bones.forEach((b) => visit(b.id))
  const joints = new Map<string, [MocapJoint, MocapJoint]>()
  for (const [name, a, b] of BONE_JOINTS) {
    const id = byName.get(name)
    if (id) joints.set(id, [a, b])
  }
  const hipsId = byName.get('Hips')

  // Leg length of the rig and of the actor: scale of the root motion.
  const rigLeg = (['UpperLeg.L', 'LowerLeg.L'] as const).reduce((sum, n) => sum + (byId.get(byName.get(n) ?? '')?.length ?? 0), 0)
  const actorLegs: number[] = []
  for (const f of frames) if (f.hipL && f.kneeL && f.ankleL) actorLegs.push(len(sub(f.hipL, f.kneeL)) + len(sub(f.kneeL, f.ankleL)))
  actorLegs.sort((a, b) => a - b)
  const actorLeg = actorLegs.length ? actorLegs[Math.floor(actorLegs.length / 2)]! : 0
  const scale = rigLeg > 0 && actorLeg > 0 ? rigLeg / actorLeg : 1
  const first = frames.find((f) => f.pelvis)?.pelvis

  const rotation = new Map<string, MotionKey[]>()
  const position = new Map<string, MotionKey[]>()
  const push = (map: Map<string, MotionKey[]>, id: string, key: MotionKey) => {
    const list = map.get(id) ?? []
    // Two video frames can land on the same timeline frame: keep the last.
    if (list.length && list[list.length - 1]!.frame === key.frame) list.pop()
    list.push(key)
    map.set(id, list)
  }
  let end = opts.start
  frames.forEach((f, i) => {
    const frame = opts.start + Math.round((i * opts.fps) / opts.sourceFps)
    end = Math.max(end, frame)
    const world = new Map<string, Quat>()
    for (const id of order) {
      const b = byId.get(id)!
      const parentWorld = b.parentId && world.has(b.parentId) ? world.get(b.parentId)! : b.parentId && rest.has(b.parentId) ? rest.get(b.parentId)!.rot : IDENTITY
      const restLocal = quatFromEuler(b.rotation)
      let w = qmul(parentWorld, restLocal)
      if (id === hipsId && f.hipL && f.hipR && f.pelvis && f.neck) {
        // The pelvis frame: left-right line and spine direction.
        const target = frameFrom(toRig(sub(f.hipL, f.hipR)), toRig(sub(f.neck, f.pelvis)))
        w = qmul(qmul(target, qinv(restFrame)), rest.get(id)!.rot)
      } else {
        const pair = joints.get(id)
        const a = pair && f[pair[0]], c = pair && f[pair[1]]
        if (a && c && len(sub(c, a)) > 1e-6) {
          const want = norm(toRig(sub(c, a)))
          const now = norm(qrot(w, [0, 1, 0]))
          w = qmul(qfromTo(now, want), w)
        } else if (!pair) {
          world.set(id, w)
          continue
        }
      }
      world.set(id, w)
      const local = qmul(qinv(parentWorld), w)
      const list = rotation.get(id)
      push(rotation, id, { frame, value: continuousEuler(eulerFromQuat(local), list?.length ? list[list.length - 1]!.value : null) })
    }
    if (hipsId && opts.rootMotion !== false && f.pelvis && first) {
      const b = byId.get(hipsId)!
      const d = toRig(sub(f.pelvis, first))
      const offset: Vec3 = [d[0] * scale, d[1] * scale, d[2] * scale]
      const parentRot = b.parentId && rest.has(b.parentId) ? rest.get(b.parentId)!.rot : IDENTITY
      const p = qrot(qinv(parentRot), offset)
      push(position, hipsId, { frame, value: [b.position[0] + p[0], b.position[1] + p[1], b.position[2] + p[2]] })
    }
  })
  return { rotation, position, end }
}

/** Validates the engine's JSON: fps and, per frame, the known joints as finite [x, y, z]. */
export function parsePoseJson(bytes: Uint8Array): { fps: number; frames: MocapFrame[] } {
  const raw = JSON.parse(new TextDecoder().decode(bytes)) as { fps?: unknown; frames?: unknown }
  const fps = typeof raw.fps === 'number' && raw.fps > 0 && raw.fps < 1000 ? raw.fps : 30
  const frames: MocapFrame[] = []
  for (const f of Array.isArray(raw.frames) ? raw.frames : []) {
    const out: MocapFrame = {}
    if (f && typeof f === 'object') {
      for (const j of MOCAP_JOINTS) {
        const v = (f as Record<string, unknown>)[j]
        if (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n))) out[j] = v as Vec3
      }
    }
    frames.push(out)
  }
  return { fps, frames }
}
