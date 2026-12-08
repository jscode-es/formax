import { buildBones, mirrorName, boneWorlds, eulerXYZ, type BoneSpec, type V3 } from '@/geometry/rig/rig'
import { composeTRS, invert, multiply } from '@/geometry/mesh/transform'
import { createArmatureNode, createBoneNode, createGroupNode } from '../project/factory'
import { addNode, removeNodes, updateNode } from '../project/scene-ops'
import type { BoneNode, Scene, Transform } from '../project/types'
import type { Command } from './command'

const uniqueName = (scene: Scene, name: string) => {
  const names = new Set(Object.values(scene.nodes).map((n) => n.name))
  if (!names.has(name)) return name
  let i = 2
  while (names.has(`${name}.${String(i).padStart(3, '0')}`)) i++
  return `${name}.${String(i).padStart(3, '0')}`
}

/** A skeleton from bone specs in armature space (auto-rig) — the armature sits at the origin. */
export function addSkeleton(name: string, specs: readonly BoneSpec[], transform?: Partial<Transform>): Command {
  const armature = createArmatureNode(name, transform)
  const built = buildBones(specs)
  const nodes = new Map<string, BoneNode>()
  for (const b of built) nodes.set(b.name, createBoneNode(b.name, b.length, { position: b.position, rotation: b.rotation }))
  return {
    labelKey: 'history.addSkeleton',
    labelParams: { name },
    selectAfter: [armature.id],
    apply: (scene) => {
      let s = addNode(scene, { ...armature, name: uniqueName(scene, name) })
      for (const b of built) s = addNode(s, nodes.get(b.name)!, b.parent ? nodes.get(b.parent)!.id : armature.id)
      return s
    },
  }
}

/** A new armature with one upright bone at `position`. */
export function addArmature(name: string, boneName: string, position: V3 = [0, 0, 0]): Command {
  const armature = createArmatureNode(name, { position })
  const bone = createBoneNode(boneName, 1)
  return {
    labelKey: 'history.addSkeleton',
    labelParams: { name },
    selectAfter: [bone.id],
    apply: (scene) => addNode(addNode(scene, { ...armature, name: uniqueName(scene, name) }), { ...bone, name: uniqueName(scene, boneName) }, armature.id),
  }
}

/** A child bone at the tail of `parentId` (a bone), continuing in the same direction. */
export function addChildBone(parentId: string, name: string): Command {
  const proto = createBoneNode(name, 1)
  return {
    labelKey: 'history.addBone',
    labelParams: { name },
    selectAfter: [proto.id],
    apply: (scene) => {
      const parent = scene.nodes[parentId]
      if (!parent || (parent.kind !== 'bone' && parent.kind !== 'armature')) return scene
      const length = parent.kind === 'bone' ? parent.length * 0.8 : 1
      const position: V3 = parent.kind === 'bone' ? [0, parent.length, 0] : [0, 0, 0]
      return addNode(scene, { ...proto, name: uniqueName(scene, name), length, transform: { ...proto.transform, position } }, parentId)
    },
  }
}

export function setBoneLength(id: string, length: number, mergeKey?: string): Command {
  const value = Math.max(0.001, length)
  return {
    labelKey: 'history.boneLength',
    ...(mergeKey ? { mergeKey } : {}),
    apply: (scene) => (scene.nodes[id]?.kind === 'bone' ? updateNode<BoneNode>(scene, id, { length: value }) : scene),
  }
}

/**
 * Mirrors the ".L" bones of an armature to ".R" (and the reverse) across its local X, for those
 * without a counterpart yet. The mirrored bone gets the mirrored parent when it exists.
 */
export function mirrorBones(armatureId: string): Command {
  return {
    labelKey: 'history.mirrorBones',
    apply: (scene) => {
      const arm = scene.nodes[armatureId]
      if (arm?.kind !== 'armature') return scene
      // Bones of this armature, parents first.
      const order: BoneNode[] = []
      const walk = (id: string) => {
        for (const c of scene.nodes[id]?.children ?? []) {
          const n = scene.nodes[c]
          if (n?.kind === 'bone') {
            order.push(n)
            walk(c)
          }
        }
      }
      walk(armatureId)
      const byName = new Map(order.map((b) => [b.name, b]))
      const worlds = boneWorlds(order.map((b) => ({ name: b.id, parent: b.parentId === armatureId ? null : b.parentId, position: b.transform.position, rotation: b.transform.rotation })))
      let s = scene
      const created = new Map<string, string>() // name → new id
      for (const b of order) {
        const target = mirrorName(b.name)
        if (!target || byName.has(target) || created.has(target)) continue
        const w = worlds.get(b.id)!
        const head: V3 = [-w[12]!, w[13]!, w[14]!]
        const tail: V3 = [-(w[12]! + w[4]! * b.length), w[13]! + w[5]! * b.length, w[14]! + w[6]! * b.length]
        const parentName = b.parentId && b.parentId !== armatureId ? s.nodes[b.parentId]?.name : null
        const mirroredParentName = parentName ? (mirrorName(parentName) ?? parentName) : null
        const parentId = mirroredParentName ? (created.get(mirroredParentName) ?? byName.get(mirroredParentName)?.id ?? null) : null
        const pWorld = parentId ? (worlds.get(parentId) ?? worldOf(s, parentId, armatureId)) : null
        const [one] = buildBones([{ name: target, parent: null, head, tail }])
        let local = composeTRS({ position: one!.position, rotation: one!.rotation, scale: [1, 1, 1] })
        if (pWorld) local = multiply(invert(pWorld)!, local)
        const node = createBoneNode(target, one!.length, { position: [local[12]!, local[13]!, local[14]!], rotation: eulerXYZ(local) })
        s = addNode(s, node, parentId ?? armatureId)
        created.set(target, node.id)
        worlds.set(node.id, pWorld ? multiply(pWorld, local) : local)
      }
      return s
    },
  }
}

/** Armature-space matrix of a bone (walking up to the armature). */
function worldOf(scene: Scene, id: string, armatureId: string) {
  const chain: string[] = []
  let cur: string | null = id
  while (cur && cur !== armatureId) {
    chain.unshift(cur)
    cur = scene.nodes[cur]?.parentId ?? null
  }
  let m = composeTRS({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
  for (const c of chain) {
    const n = scene.nodes[c]!
    m = multiply(m, composeTRS({ position: n.transform.position, rotation: n.transform.rotation, scale: [1, 1, 1] }))
  }
  return m
}

/** Binds a mesh to an armature with precomputed weights; bones remember this pose as their rest. */
export function bindSkin(meshNodeId: string, skin: import('../project/types').SkinData, skinId: string): Command {
  return {
    labelKey: 'history.bindSkin',
    apply: (scene) => {
      const node = scene.nodes[meshNodeId]
      if (node?.kind !== 'mesh') return scene
      let s: Scene = { ...scene, skins: { ...(scene.skins ?? {}), [skinId]: skin } }
      s = updateNode<import('../project/types').MeshNode>(s, meshNodeId, { skinId })
      for (const id of skin.bones) {
        const b = s.nodes[id]
        if (b?.kind === 'bone' && !b.rest) s = updateNode<BoneNode>(s, id, { rest: b.transform })
      }
      return s
    },
  }
}

export function unbindSkin(meshNodeIds: readonly string[]): Command {
  return {
    labelKey: 'history.unbindSkin',
    apply: (scene) => {
      let s = scene
      for (const id of meshNodeIds) {
        const n = s.nodes[id]
        if (n?.kind === 'mesh' && n.skinId) {
          const { skinId: _, ...rest } = n
          s = { ...s, nodes: { ...s.nodes, [id]: rest } }
        }
      }
      return gcSkins(s)
    },
  }
}

/** New joints/weights for a skin (weight painting); one undo step for a whole painting session. */
export function setSkinWeights(skinId: string, joints: Uint32Array, weights: Float32Array): Command {
  return {
    labelKey: 'history.weightPaint',
    apply: (scene) => {
      const skin = scene.skins?.[skinId]
      if (!skin || skin.joints.length !== joints.length || skin.weights.length !== weights.length) return scene
      return { ...scene, skins: { ...scene.skins, [skinId]: { ...skin, joints: Uint32Array.from(joints), weights: Float32Array.from(weights) } } }
    },
  }
}

/** Puts every bone of the armature back on its rest (bind) transform. */
export function resetPose(armatureId: string): Command {
  return {
    labelKey: 'history.resetPose',
    apply: (scene) => {
      let s = scene
      const walk = (id: string) => {
        for (const c of s.nodes[id]?.children ?? []) {
          const n = s.nodes[c]
          if (n?.kind === 'bone') {
            if (n.rest) s = updateNode<BoneNode>(s, c, { transform: n.rest })
            walk(c)
          }
        }
      }
      walk(armatureId)
      return s
    },
  }
}

function gcSkins(scene: Scene): Scene {
  if (!scene.skins) return scene
  const used = new Set(Object.values(scene.nodes).flatMap((n) => (n.kind === 'mesh' && n.skinId ? [n.skinId] : [])))
  return { ...scene, skins: Object.fromEntries(Object.entries(scene.skins).filter(([id]) => used.has(id))) }
}

/**
 * IK target (B11.3): a new empty at `position` (world) that bone `boneId`'s joint follows from now
 * on, turning `chain` parent bones. The solve happens when the pose is evaluated, not here.
 */
export function addIkTarget(boneId: string, name: string, position: [number, number, number], chain: number): Command {
  const target = createGroupNode(name, { position })
  return {
    labelKey: 'history.addIkTarget',
    selectAfter: [target.id],
    apply: (scene) => {
      const bone = scene.nodes[boneId]
      if (bone?.kind !== 'bone') return scene
      let s = addNode(scene, { ...target, name: uniqueName(scene, name) }, null)
      s = updateNode<BoneNode>(s, boneId, { ik: { targetId: target.id, chain: Math.max(1, Math.round(chain)) } })
      return s
    },
  }
}

/** Removes the IK target of these bones (and its empty, when nothing else uses it). */
export function removeIkTargets(boneIds: readonly string[]): Command {
  return {
    labelKey: 'history.removeIkTarget',
    apply: (scene) => {
      let s = scene
      const targets = new Set<string>()
      for (const id of boneIds) {
        const n = s.nodes[id]
        if (n?.kind !== 'bone' || !n.ik) continue
        targets.add(n.ik.targetId)
        const { ik: _, ...rest } = n
        s = { ...s, nodes: { ...s.nodes, [id]: rest } }
      }
      const used = new Set(Object.values(s.nodes).flatMap((n) => (n.kind === 'bone' && n.ik ? [n.ik.targetId] : [])))
      const drop = [...targets].filter((t) => !used.has(t) && s.nodes[t]?.kind === 'group' && !(s.nodes[t]!.children.length))
      return drop.length ? removeNodes(s, drop) : s
    },
  }
}
