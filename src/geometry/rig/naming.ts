/**
 * Bone naming schemes for the generated humanoid (B11.2), so game engines recognise the skeleton
 * on import: "formax" (Blender-style `UpperArm.L`), "mixamo" (`LeftArm`, auto-mapped by Unity's
 * Humanoid avatar and most retargeting tools) and "unreal" (UE mannequin `upperarm_l`).
 * Pure TS: the specs keep their order and hierarchy, only names change.
 */
import type { BoneSpec } from './rig'

export const BONE_NAMINGS = ['formax', 'mixamo', 'unreal'] as const
export type BoneNaming = (typeof BONE_NAMINGS)[number]

const CENTRE: Record<string, [string, string]> = {
  Hips: ['Hips', 'pelvis'],
  Spine: ['Spine', 'spine_01'],
  Chest: ['Spine1', 'spine_02'],
  Neck: ['Neck', 'neck_01'],
  Head: ['Head', 'head'],
}

const SIDED: Record<string, [string, string]> = {
  Shoulder: ['Shoulder', 'clavicle'],
  UpperArm: ['Arm', 'upperarm'],
  LowerArm: ['ForeArm', 'lowerarm'],
  Hand: ['Hand', 'hand'],
  UpperLeg: ['UpLeg', 'thigh'],
  LowerLeg: ['Leg', 'calf'],
  Foot: ['Foot', 'foot'],
  Toes: ['ToeBase', 'ball'],
}

const FINGER: Record<string, [string, string]> = {
  Thumb: ['HandThumb', 'thumb'],
  Index: ['HandIndex', 'index'],
  Middle: ['HandMiddle', 'middle'],
  Ring: ['HandRing', 'ring'],
  Little: ['HandPinky', 'pinky'],
}

/** Name of a generated bone in another scheme (unknown names are kept). */
export function boneName(name: string, scheme: BoneNaming): string {
  if (scheme === 'formax') return name
  const k = scheme === 'mixamo' ? 0 : 1
  const centre = CENTRE[name]
  if (centre) return centre[k]
  const m = /^([A-Za-z]+?)(\d)?\.(L|R)$/.exec(name)
  if (!m) return name
  const [, base, digit, side] = m as unknown as [string, string, string | undefined, 'L' | 'R']
  if (digit) {
    const f = FINGER[base]
    if (!f) return name
    return k === 0 ? `${side === 'L' ? 'Left' : 'Right'}${f[0]}${digit}` : `${f[1]}_0${digit}_${side.toLowerCase()}`
  }
  const s = SIDED[base]
  if (!s) return name
  return k === 0 ? `${side === 'L' ? 'Left' : 'Right'}${s[0]}` : `${s[1]}_${side.toLowerCase()}`
}

/** The specs renamed to `scheme` (parents follow). */
export function renameBones(specs: readonly BoneSpec[], scheme: BoneNaming): BoneSpec[] {
  return specs.map((s) => ({ ...s, name: boneName(s.name, scheme), parent: s.parent && boneName(s.parent, scheme) }))
}

const CANONICAL: string[] = [
  ...Object.keys(CENTRE),
  ...Object.keys(SIDED).flatMap((b) => [`${b}.L`, `${b}.R`]),
]
const CANONICAL_BY_NAME = new Map<string, string>()
for (const c of CANONICAL) for (const scheme of BONE_NAMINGS) CANONICAL_BY_NAME.set(boneName(c, scheme).toLowerCase(), c)

/**
 * The ForMax name ("UpperArm.L") of a body bone named in any scheme, or null (fingers, others).
 * Namespace prefixes are ignored ("mixamorig:LeftArm", "mixamorigLeftArm", "Armature|Hips").
 */
export function canonicalBoneName(name: string): string | null {
  // three.js loaders drop the colon ("mixamorig:Hips" → "mixamorigHips").
  return CANONICAL_BY_NAME.get(name.replace(/^.*[:|]/, '').replace(/^mixamorig_?/i, '').toLowerCase()) ?? null
}

/** Side of a bone from its name (ForMax, Mixamo, Unreal or a generic _l / Left prefix). */
export function boneSide(name: string): 'L' | 'R' | undefined {
  const c = canonicalBoneName(name)
  if (c?.endsWith('.L')) return 'L'
  if (c?.endsWith('.R')) return 'R'
  const n = name.replace(/^.*[:|]/, '')
  if (/(^left|[._ -]l$|[._]l[._])/i.test(n)) return 'L'
  if (/(^right|[._ -]r$|[._]r[._])/i.test(n)) return 'R'
  return undefined
}
