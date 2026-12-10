/**
 * Motion from text (ForMax Motion Text = HY-Motion, ADR 0045): SMPL / SMPL-H joint positions per
 * frame become the body joints that motion from video retargets (mocap-retarget). Pure TS.
 *
 * HY-Motion writes metres with Y up and the actor facing +Z, but the axes are not taken on trust:
 * they come from the body itself (pelvis → neck is up, right hip → left hip is the actor's left),
 * averaged over the first frames, so a Z-up or turned output lands the same way.
 */
import type { MocapFrame, MocapJoint } from './mocap-retarget'
import type { Vec3 } from './quat'

/** SMPL body joints (the first 22 of SMPL, SMPL-H and SMPL-X) used by the retarget. */
const BODY: Partial<Record<MocapJoint, number>> = {
  pelvis: 0, hipL: 1, hipR: 2, kneeL: 4, kneeR: 5, ankleL: 7, ankleR: 8, toeL: 10, toeR: 11,
  neck: 12, head: 15, shoulderL: 16, shoulderR: 17, elbowL: 18, elbowR: 19, wristL: 20, wristR: 21,
}
/** Where the hand points: SMPL-H's middle finger base (52 joints) or SMPL's hand joint (24). */
const HAND: Record<number, { handL: number; handR: number }> = { 52: { handL: 25, handR: 40 }, 24: { handL: 22, handR: 23 } }

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/**
 * Actor axes from the first frames: up (pelvis → neck), left (right hip → left hip, made
 * perpendicular to up) and forward = left × up, as mocap-retarget expects (+X left, +Y up, +Z forward).
 */
export function actorAxes(frames: readonly (readonly Vec3[])[]): { left: Vec3; up: Vec3; forward: Vec3 } {
  let up: Vec3 = [0, 0, 0]
  let left: Vec3 = [0, 0, 0]
  for (const f of frames.slice(0, 10)) {
    up = add(up, sub(f[BODY.neck!]!, f[BODY.pelvis!]!))
    left = add(left, sub(f[BODY.hipL!]!, f[BODY.hipR!]!))
  }
  up = norm(up)
  left = norm(sub(left, scale(up, dot(left, up))))
  return { left, up, forward: cross(left, up) }
}

/**
 * Parses the engine's JSON ({ fps, joints, keypoints[frame][joint][xyz] }) into mocap frames in the
 * actor's axes, with the feet of the first frame on y = 0 (the retarget moves the hips from there).
 */
export function parseSmplhJson(bytes: Uint8Array): { fps: number; frames: MocapFrame[] } {
  const raw = JSON.parse(new TextDecoder().decode(bytes)) as { fps?: unknown; keypoints?: unknown }
  const fps = typeof raw.fps === 'number' && raw.fps > 0 && raw.fps < 1000 ? raw.fps : 30
  const points: Vec3[][] = []
  for (const f of Array.isArray(raw.keypoints) ? raw.keypoints : []) {
    if (!Array.isArray(f) || f.length < 22) continue
    const frame = f.map((p: unknown) => (Array.isArray(p) && p.length === 3 && p.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (p as Vec3) : null))
    if (frame.slice(0, 22).some((p) => p === null)) continue
    points.push(frame as Vec3[])
  }
  if (!points.length) return { fps, frames: [] }
  const { left, up, forward } = actorAxes(points)
  const hand = HAND[points[0]!.length]
  const toActor = (p: Vec3): Vec3 => [dot(p, left), dot(p, up), dot(p, forward)]
  const floor = Math.min(...points[0]!.slice(0, 22).map((p) => dot(p, up)))
  const frames = points.map((f) => {
    const out: MocapFrame = {}
    for (const [joint, i] of Object.entries(BODY) as [MocapJoint, number][]) out[joint] = toActor(f[i]!)
    if (hand && f[hand.handL] && f[hand.handR]) {
      out.handL = toActor(f[hand.handL]!)
      out.handR = toActor(f[hand.handR]!)
    }
    for (const v of Object.values(out)) v[1] -= floor
    return out
  })
  return { fps, frames }
}
