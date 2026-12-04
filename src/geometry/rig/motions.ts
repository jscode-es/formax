/**
 * Procedural body motions for humanoid armatures (B12.3): walk, run, idle, jump, wave, dance,
 * nod and head shake, as keyframes on the bones. Pure TS.
 *
 * Each motion is a pose per phase written in the character's own axes (side, up, forward),
 * found from the rest skeleton (hips → feet, feet → toes), so it works whatever way the model
 * faces and with any of the naming schemes. A rotation Q in character space becomes the bone's
 * local rotation P⁻¹·Q·P·L (P: parent's rest rotation, L: the bone's rest local rotation).
 */
import { canonicalBoneName } from './naming'

export type Vec3 = [number, number, number]
type Quat = [number, number, number, number] // x y z w

export const MOTIONS = ['walk', 'run', 'idle', 'jump', 'wave', 'dance', 'nod', 'shake'] as const
export type MotionKind = (typeof MOTIONS)[number]

export interface MotionBone {
  id: string
  name: string
  /** Parent bone id (null under the armature). */
  parentId: string | null
  /** Rest local transform (position in parent space, Euler XYZ radians). */
  position: Vec3
  rotation: Vec3
  length: number
}

export interface MotionOptions {
  kind: MotionKind
  /** First frame and frames per second. */
  start: number
  fps: number
  seconds: number
  /** Playback speed (1 = normal). */
  speed?: number
  /** Movement size (1 = normal). */
  amount?: number
}

export interface MotionKey {
  frame: number
  value: Vec3
}

export interface MotionResult {
  /** Rotation keys per bone id (and position keys for the hips). */
  rotation: Map<string, MotionKey[]>
  position: Map<string, MotionKey[]>
  /** Last frame written. */
  end: number
}

// ── quaternions ────────────────────────────────────────────────────────────
const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
const qinv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]
const qaxis = (axis: Vec3, rad: number): Quat => {
  const s = Math.sin(rad / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(rad / 2)]
}
const qrot = (q: Quat, v: Vec3): Vec3 => {
  const r = qmul(qmul(q, [v[0], v[1], v[2], 0]), qinv(q))
  return [r[0], r[1], r[2]]
}
/** Euler XYZ (three.js order) → quaternion. */
export function quatFromEuler(e: Vec3): Quat {
  const c1 = Math.cos(e[0] / 2), c2 = Math.cos(e[1] / 2), c3 = Math.cos(e[2] / 2)
  const s1 = Math.sin(e[0] / 2), s2 = Math.sin(e[1] / 2), s3 = Math.sin(e[2] / 2)
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3]
}
/** Quaternion → Euler XYZ (three.js order). */
export function eulerFromQuat(q: Quat): Vec3 {
  const [x, y, z, w] = q
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - z * w), m13 = 2 * (x * z + y * w)
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - x * w)
  const m32 = 2 * (y * z + x * w), m33 = 1 - 2 * (x * x + y * y)
  const ey = Math.asin(Math.max(-1, Math.min(1, m13)))
  if (Math.abs(m13) < 0.9999999) return [Math.atan2(-m23, m33), ey, Math.atan2(-m12, m11)]
  return [Math.atan2(m32, m22), ey, 0]
}
const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const deg = Math.PI / 180

// ── poses ──────────────────────────────────────────────────────────────────
/** Rotations about the character's axes, applied in order (degrees). */
type Turn = ['s' | 'u' | 'f', number]
interface Pose {
  turns: Map<string, Turn[]>
  /** Hips offset in leg lengths along (side, up, forward). */
  hips?: Vec3
}

interface Rig {
  /** Rest angle (degrees) between each upper arm and straight down. */
  armDown: { L: number; R: number }
}

const sin = (t: number) => Math.sin(2 * Math.PI * t)
const cos = (t: number) => Math.cos(2 * Math.PI * t)

/** Arms from their rest angle to `fromDown` degrees off straight down (side-specific sign). */
function armsTo(rig: Rig, side: 'L' | 'R', fromDown: number): Turn {
  const a = rig.armDown[side] - fromDown
  // About forward, −θ turns the left arm (+side) down and +θ the right one.
  return ['f', side === 'L' ? -a : a]
}
/** Forearm bent forward (T-pose: the forearm points along ±side, it turns about up). */
const elbow = (side: 'L' | 'R', d: number): Turn => ['u', side === 'L' ? -d : d]

function pose(kind: MotionKind, t: number, rig: Rig, amt: number): Pose {
  const turns = new Map<string, Turn[]>()
  const add = (bone: string, ...ts: Turn[]) => turns.set(bone, [...(turns.get(bone) ?? []), ...ts.map(([a, d]) => [a, d * amt] as Turn)])
  const raw = (bone: string, ...ts: Turn[]) => turns.set(bone, [...(turns.get(bone) ?? []), ...ts])
  const relaxedArms = (swingL = 0, swingR = 0, bend = 10) => {
    raw('UpperArm.L', armsTo(rig, 'L', 12))
    raw('UpperArm.R', armsTo(rig, 'R', 12))
    add('UpperArm.L', ['s', swingL])
    add('UpperArm.R', ['s', swingR])
    add('LowerArm.L', elbow('L', bend))
    add('LowerArm.R', elbow('R', bend))
  }
  switch (kind) {
    case 'idle': {
      relaxedArms(0, 0, 8)
      add('Chest', ['s', -1.5 * sin(t)])
      add('Spine', ['u', 1.5 * sin(t / 2)])
      add('Head', ['u', 3 * sin(t / 2 + 0.1)])
      return { turns, hips: [0.005 * sin(t / 2), -0.004 * (1 - cos(t)), 0] }
    }
    case 'walk':
    case 'run': {
      const run = kind === 'run'
      const thigh = run ? 40 : 25, knee = run ? 75 : 45, arm = run ? 35 : 18
      // Phase 0: left leg forward. Thigh +θ about side swings the leg back.
      add('UpperLeg.L', ['s', -thigh * sin(t)])
      add('UpperLeg.R', ['s', thigh * sin(t)])
      // The knee bends while the leg swings forward (second half of its back swing).
      add('LowerLeg.L', ['s', knee * Math.max(0, sin(t + 0.6)) + 5])
      add('LowerLeg.R', ['s', knee * Math.max(0, sin(t + 0.1)) + 5])
      add('Foot.L', ['s', -10 * sin(t + 0.25)])
      add('Foot.R', ['s', 10 * sin(t + 0.25)])
      relaxedArms(arm * sin(t), -arm * sin(t), run ? 75 : 15)
      add('Spine', ['s', run ? 12 : 3], ['u', (run ? 8 : 5) * sin(t)])
      add('Chest', ['u', -(run ? 6 : 4) * sin(t)])
      return { turns, hips: [0, (run ? 0.04 : 0.025) * (cos(2 * t) - 1) / 2, 0] }
    }
    case 'jump': {
      // 0–0.3 crouch, 0.3–0.45 push, 0.45–0.75 air, 0.75–0.9 landing, back to rest.
      const crouch = t < 0.3 ? Math.sin((t / 0.3) * Math.PI * 0.5) : t < 0.45 ? 1 - (t - 0.3) / 0.15 : t < 0.75 ? 0 : t < 0.9 ? Math.sin(((t - 0.75) / 0.15) * Math.PI * 0.5) : 1 - (t - 0.9) / 0.1
      const air = t < 0.3 ? 0 : t < 0.75 ? Math.sin(((t - 0.3) / 0.45) * Math.PI) : 0
      add('UpperLeg.L', ['s', -55 * crouch + 10 * air])
      add('UpperLeg.R', ['s', -55 * crouch + 10 * air])
      add('LowerLeg.L', ['s', 95 * crouch + 20 * air])
      add('LowerLeg.R', ['s', 95 * crouch + 20 * air])
      add('Foot.L', ['s', -40 * crouch - 25 * air])
      add('Foot.R', ['s', -40 * crouch - 25 * air])
      add('Spine', ['s', 25 * crouch])
      // Arms swing back in the crouch and up in the air.
      raw('UpperArm.L', armsTo(rig, 'L', 12 + 120 * air))
      raw('UpperArm.R', armsTo(rig, 'R', 12 + 120 * air))
      add('UpperArm.L', ['s', 35 * crouch])
      add('UpperArm.R', ['s', 35 * crouch])
      return { turns, hips: [0, -0.3 * crouch + 0.45 * air, 0] }
    }
    case 'wave': {
      raw('UpperArm.L', armsTo(rig, 'L', 12))
      add('LowerArm.L', elbow('L', 10))
      raw('UpperArm.R', armsTo(rig, 'R', 150))
      add('LowerArm.R', ['f', 20 * sin(t * 2)])
      add('Hand.R', ['f', 10 * sin(t * 2 + 0.1)])
      add('Head', ['u', 6], ['s', -3 * sin(t)])
      add('Chest', ['f', 3])
      return { turns }
    }
    case 'dance': {
      // Side to side every beat, arms pumping, a small bounce.
      const sway = sin(t)
      add('Hips', ['f', 6 * sway])
      add('Spine', ['f', -8 * sway])
      add('Chest', ['u', 10 * sway])
      add('Head', ['f', 6 * sway])
      add('UpperLeg.L', ['s', -12 * Math.max(0, sway)])
      add('UpperLeg.R', ['s', -12 * Math.max(0, -sway)])
      add('LowerLeg.L', ['s', 25 * Math.max(0, sway) + 8])
      add('LowerLeg.R', ['s', 25 * Math.max(0, -sway) + 8])
      raw('UpperArm.L', armsTo(rig, 'L', 60 + 50 * Math.max(0, sin(t * 2))))
      raw('UpperArm.R', armsTo(rig, 'R', 60 + 50 * Math.max(0, -sin(t * 2))))
      add('LowerArm.L', elbow('L', 70))
      add('LowerArm.R', elbow('R', 70))
      return { turns, hips: [0.03 * sway, 0.02 * (cos(t * 2) - 1) / 2, 0] }
    }
    case 'nod': {
      relaxedArms()
      add('Head', ['s', 14 * Math.max(0, sin(t * 2))])
      add('Neck', ['s', 5 * Math.max(0, sin(t * 2))])
      return { turns }
    }
    case 'shake': {
      relaxedArms()
      add('Head', ['u', 25 * sin(t * 2)])
      add('Neck', ['u', 8 * sin(t * 2)])
      return { turns }
    }
  }
}

/** Seconds per cycle at speed 1. */
const CYCLE: Record<MotionKind, number> = { walk: 1.1, run: 0.7, idle: 4, jump: 1.2, wave: 1.6, dance: 1, nod: 1.2, shake: 1.2 }
const LOOPING: Record<MotionKind, boolean> = { walk: true, run: true, idle: true, jump: false, wave: true, dance: true, nod: true, shake: true }

/** Character axes from the rest skeleton: side (to its left), up, forward. */
function characterFrame(world: Map<string, { pos: Vec3; rot: Quat }>, byName: Map<string, string>): { s: Vec3; u: Vec3; f: Vec3 } {
  const at = (n: string) => world.get(byName.get(n) ?? '')?.pos
  const hipL = at('UpperLeg.L'), hipR = at('UpperLeg.R'), hips = at('Hips'), head = at('Head') ?? at('Neck') ?? at('Chest')
  let u: Vec3 = hips && head ? norm(sub(head, hips)) : [0, 1, 0]
  let s: Vec3 = hipL && hipR ? norm(sub(hipL, hipR)) : [1, 0, 0]
  // Keep the frame orthogonal (side ⟂ up), then forward from the right-handed basis.
  s = norm(sub(s, [u[0] * dot(s, u), u[1] * dot(s, u), u[2] * dot(s, u)]))
  let f = cross(s, u)
  // Toes point forward: flip if the basis disagrees.
  const foot = at('Foot.L'), toes = at('Toes.L')
  if (foot && toes && dot(sub(toes, foot), f) < 0) {
    s = [-s[0], -s[1], -s[2]]
    f = cross(s, u)
  }
  u = norm(u)
  return { s, u, f: norm(f) }
}

/**
 * Keyframes of a motion for a humanoid skeleton (bones from the generated rig or any armature
 * using the ForMax, Mixamo or Unreal names). Bones the motion does not use get no keys.
 */
export function generateMotion(bones: readonly MotionBone[], opts: MotionOptions): MotionResult {
  const byId = new Map(bones.map((b) => [b.id, b]))
  const byName = new Map<string, string>()
  for (const b of bones) {
    const c = canonicalBoneName(b.name)
    if (c && !byName.has(c)) byName.set(c, b.id)
  }
  // Rest transforms in armature space (scale ignored: rigs are built unscaled).
  const world = new Map<string, { pos: Vec3; rot: Quat }>()
  const solve = (id: string): { pos: Vec3; rot: Quat } => {
    const hit = world.get(id)
    if (hit) return hit
    const b = byId.get(id)!
    const local = quatFromEuler(b.rotation)
    const parent = b.parentId && byId.has(b.parentId) ? solve(b.parentId) : null
    const w = parent ? { pos: ((p) => [parent.pos[0] + p[0], parent.pos[1] + p[1], parent.pos[2] + p[2]] as Vec3)(qrot(parent.rot, b.position)), rot: qmul(parent.rot, local) } : { pos: b.position, rot: local }
    world.set(id, w)
    return w
  }
  for (const b of bones) solve(b.id)
  const axes = characterFrame(world, byName)

  const armAngle = (side: 'L' | 'R') => {
    const id = byName.get(`UpperArm.${side}`)
    if (!id) return 90
    const dir = qrot(world.get(id)!.rot, [0, 1, 0])
    return Math.acos(Math.max(-1, Math.min(1, -dot(norm(dir), axes.u)))) / deg
  }
  const rig: Rig = { armDown: { L: armAngle('L'), R: armAngle('R') } }
  const legLen = (['UpperLeg.L', 'LowerLeg.L'] as const).reduce((sum, n) => sum + (byId.get(byName.get(n) ?? '')?.length ?? 0), 0) || 1

  const speed = Math.max(0.1, opts.speed ?? 1)
  const amt = Math.max(0, opts.amount ?? 1)
  const cycleFrames = Math.max(4, Math.round((CYCLE[opts.kind] / speed) * opts.fps))
  const total = Math.max(1, Math.round(opts.seconds * opts.fps))
  // 8 keys per cycle are enough for bézier to follow these curves; one-shot motions get 12.
  const perCycle = LOOPING[opts.kind] ? 8 : 12
  const step = Math.max(1, cycleFrames / perCycle)
  const frames: number[] = []
  if (LOOPING[opts.kind]) {
    const cycles = Math.max(1, Math.round(total / cycleFrames))
    for (let k = 0; k <= cycles * perCycle; k++) frames.push(Math.round(k * step))
  } else for (let k = 0; k <= perCycle; k++) frames.push(Math.round(k * step))

  const rotation = new Map<string, MotionKey[]>()
  const position = new Map<string, MotionKey[]>()
  const hipsId = byName.get('Hips')
  for (const local of [...new Set(frames)]) {
    const t = LOOPING[opts.kind] ? (local % cycleFrames) / cycleFrames : local / Math.max(1, frames[frames.length - 1]!)
    const p = pose(opts.kind, t, rig, amt)
    const frame = opts.start + local
    for (const [name, turns] of p.turns) {
      const id = byName.get(name)
      if (!id) continue
      const bone = byId.get(id)!
      let q: Quat = [0, 0, 0, 1]
      for (const [axis, d] of turns) q = qmul(qaxis(axes[axis], d * deg), q)
      const parentRot = bone.parentId && world.has(bone.parentId) ? world.get(bone.parentId)!.rot : ([0, 0, 0, 1] as Quat)
      const localQ = qmul(qmul(qmul(qinv(parentRot), q), parentRot), quatFromEuler(bone.rotation))
      const list = rotation.get(id) ?? []
      list.push({ frame, value: eulerFromQuat(localQ) })
      rotation.set(id, list)
    }
    if (hipsId && p.hips) {
      const bone = byId.get(hipsId)!
      const d = p.hips
      const offset: Vec3 = [0, 1, 2].map((k) => (axes.s[k]! * d[0] + axes.u[k]! * d[1] + axes.f[k]! * d[2]) * legLen * amt) as Vec3
      const parentRot = bone.parentId && world.has(bone.parentId) ? world.get(bone.parentId)!.rot : ([0, 0, 0, 1] as Quat)
      const inParent = qrot(qinv(parentRot), offset)
      const list = position.get(hipsId) ?? []
      list.push({ frame, value: [bone.position[0] + inParent[0], bone.position[1] + inParent[1], bone.position[2] + inParent[2]] })
      position.set(hipsId, list)
    }
  }
  return { rotation, position, end: opts.start + frames[frames.length - 1]! }
}

/**
 * Reads a motion request written in Spanish or English ("andar rápido 4 segundos",
 * "wave slowly"): the motion, speed, amount and duration it mentions. Null when it names none.
 */
export function parseMotionPrompt(text: string): { kind: MotionKind; speed: number; amount: number; seconds: number | null } | null {
  const s = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  const words: [MotionKind, RegExp][] = [
    ['run', /\b(corr|run|sprint|trot)/],
    ['walk', /\b(and(a|ar|ando|e|en)\b|camin|pase|walk|stroll|step)/],
    ['jump', /\b(salt|brinc|jump|hop|leap)/],
    ['wave', /\b(salud|hola|adios|wave|hello|greet|bye)/],
    ['dance', /\b(bail|danc|baile)/],
    ['nod', /\b(asient|si con la cabeza|nod|yes)/],
    ['shake', /\b(nieg|no con la cabeza|shake|head no)/],
    ['idle', /\b(respir|repos|quiet|espera|idle|breath|stand|parad|quieto)/],
  ]
  const kind = words.find(([, re]) => re.test(s))?.[0]
  if (!kind) return null
  let speed = 1
  if (/\b(muy rapid|very fast|super)/.test(s)) speed = 1.8
  else if (/\b(rapid|deprisa|fast|quick|energet|energic)/.test(s)) speed = 1.4
  else if (/\b(muy lent|very slow)/.test(s)) speed = 0.5
  else if (/\b(lent|despacio|slow|calm|tranquil|relaj)/.test(s)) speed = 0.7
  let amount = 1
  if (/\b(exager|grande|amplio|big|exaggerat|wide)/.test(s)) amount = 1.4
  else if (/\b(suave|sutil|pequen|small|subtle|gentle)/.test(s)) amount = 0.6
  const m = /(\d+(?:[.,]\d+)?)\s*(s\b|seg|sec)/.exec(s)
  const seconds = m ? Math.min(30, Math.max(0.5, Number(m[1]!.replace(',', '.')))) : null
  return { kind, speed, amount, seconds }
}
