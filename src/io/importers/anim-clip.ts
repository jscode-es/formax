/**
 * Skeletal animation from FBX or glTF files (B12.3), e.g. Mixamo clips: the file's bone tree and
 * its first animation, sampled once per scene frame, in the same shape as a BVH capture
 * (io/importers/bvh) so it can come in as a new armature or be retargeted.
 */
import * as THREE from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { unwrapEuler, type Vec3 } from '@/geometry/rig/quat'
import type { MocapClip } from './bvh'

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

export class AnimationImportError extends Error {}

async function load(bytes: Uint8Array, ext: string): Promise<{ root: THREE.Object3D; clips: THREE.AnimationClip[]; toMetres: number }> {
  if (ext === 'fbx') {
    const root = new FBXLoader().parse(toArrayBuffer(bytes), '')
    // FBX unit: centimetres per unit (see import-model).
    const cm = Number(root.userData.unitScaleFactor ?? 1)
    return { root, clips: root.animations, toMetres: (Number.isFinite(cm) && cm > 0 ? cm : 1) / 100 }
  }
  const gltf = await new GLTFLoader().parseAsync(ext === 'gltf' ? new TextDecoder().decode(bytes) : toArrayBuffer(bytes), '')
  return { root: gltf.scene, clips: gltf.animations, toMetres: 1 }
}

/** Bones of the file, parents first (top bones: those whose parent is not a bone). */
function boneList(root: THREE.Object3D): THREE.Bone[] {
  const out: THREE.Bone[] = []
  const walk = (o: THREE.Object3D) => {
    if ((o as THREE.Bone).isBone) out.push(o as THREE.Bone)
    for (const c of o.children) walk(c)
  }
  walk(root)
  return out
}

export async function animationClipFromFile(bytes: Uint8Array, fileName: string, fps: number): Promise<MocapClip & { seconds: number; clipName: string }> {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  const { root, clips, toMetres } = await load(bytes, ext)
  const bones = boneList(root)
  if (!bones.length) throw new AnimationImportError('no skeleton in the file')
  const clip = clips.find((c) => c.duration > 0)
  if (!clip) throw new AnimationImportError('no animation in the file')
  const index = new Map(bones.map((b, k) => [b, k]))

  // Metres per bone unit: the scale above each top bone (armature node) times the file unit.
  root.updateMatrixWorld(true)
  const topOf = (k: number) => {
    let i = k
    while (index.has(bones[i]!.parent as THREE.Bone)) i = index.get(bones[i]!.parent as THREE.Bone)!
    return i
  }
  const metres = new Map<number, number>()
  const factor = (k: number) => {
    const top = topOf(k)
    let m = metres.get(top)
    if (m === undefined) {
      const s = new THREE.Vector3(1, 1, 1)
      bones[top]!.parent?.getWorldScale(s)
      m = ((s.x + s.y + s.z) / 3) * toMetres
      metres.set(top, m)
    }
    return m
  }
  const restOf = (b: THREE.Bone, k: number) => ({
    position: b.position.toArray().map((v) => v * factor(k)) as Vec3,
    rotation: [b.rotation.x, b.rotation.y, b.rotation.z] as Vec3,
  })
  const rest = bones.map((b, k) => restOf(b, k))
  const length = (b: THREE.Bone, k: number) => {
    const child = b.children.find((c) => (c as THREE.Bone).isBone)
    return child ? Math.max(0.01, child.position.length() * factor(k)) : 0.05
  }

  const mixer = new THREE.AnimationMixer(root)
  // Play once and hold the last pose (a looping action would wrap the final frame back to 0).
  const action = mixer.clipAction(clip)
  action.setLoop(THREE.LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  const total = Math.max(1, Math.round(clip.duration * fps))
  const frames: number[] = []
  const rotation: Vec3[][] = bones.map(() => [])
  const topBones = new Set(bones.map((b, k) => (index.has(b.parent as THREE.Bone) ? -1 : k)).filter((k) => k >= 0))
  const position: (Vec3[] | null)[] = bones.map((_, k) => (topBones.has(k) ? [] : null))
  const e = new THREE.Euler()
  for (let f = 0; f <= total; f++) {
    mixer.setTime(Math.min(clip.duration, f / fps))
    frames.push(f)
    bones.forEach((b, k) => {
      e.setFromQuaternion(b.quaternion, 'XYZ')
      const list = rotation[k]!
      list.push(unwrapEuler([e.x, e.y, e.z], list.length ? list[list.length - 1]! : null))
      position[k]?.push(b.position.toArray().map((v) => v * factor(k)) as Vec3)
    })
  }
  mixer.stopAllAction()
  return {
    bones: bones.map((b, k) => ({ name: b.name, parent: index.get(b.parent as THREE.Bone) ?? -1, length: length(b, k), rest: rest[k]! })),
    frames,
    rotation,
    position,
    scale: factor(0),
    seconds: clip.duration,
    clipName: clip.name,
  }
}
