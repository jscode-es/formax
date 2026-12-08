import { pruneAnimation } from '../animation/animation'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import type { PointCloudData } from '@/geometry/points/point-cloud'
import type { PbrMaterial, Scene, SceneNode, Transform } from './types'

/**
 * Pure, immutable scene operations. Each returns a new Scene and never mutates the input.
 * Commands are built on top of these.
 */

export function addNode(scene: Scene, node: SceneNode, parentId: string | null = null, index?: number): Scene {
  const placed = { ...node, parentId }
  const nodes = { ...scene.nodes, [node.id]: placed }
  if (parentId) {
    const parent = scene.nodes[parentId]
    if (!parent) throw new Error(`Parent ${parentId} not found`)
    const children = [...parent.children]
    children.splice(index ?? children.length, 0, node.id)
    nodes[parentId] = { ...parent, children }
    return { ...scene, nodes }
  }
  const rootIds = [...scene.rootIds]
  rootIds.splice(index ?? rootIds.length, 0, node.id)
  return { ...scene, nodes, rootIds }
}

/** All descendant ids (depth-first), excluding the node itself. */
export function descendants(scene: Scene, id: string): string[] {
  const out: string[] = []
  const walk = (nid: string) => {
    for (const c of scene.nodes[nid]?.children ?? []) {
      out.push(c)
      walk(c)
    }
  }
  walk(id)
  return out
}

/** Removes nodes and their descendants. Meshes/materials no longer referenced are dropped too. */
export function removeNodes(scene: Scene, ids: readonly string[]): Scene {
  const doomed = new Set<string>()
  for (const id of ids) {
    if (!scene.nodes[id]) continue
    doomed.add(id)
    for (const d of descendants(scene, id)) doomed.add(d)
  }
  if (doomed.size === 0) return scene

  const nodes: Record<string, SceneNode> = {}
  for (const [id, n] of Object.entries(scene.nodes)) {
    if (doomed.has(id)) continue
    nodes[id] = n.children.some((c) => doomed.has(c)) ? { ...n, children: n.children.filter((c) => !doomed.has(c)) } : n
  }
  return gc({ ...scene, nodes, rootIds: scene.rootIds.filter((id) => !doomed.has(id)) })
}

/** Drops meshes, point clouds and materials that no node references. */
export function gc(scene: Scene): Scene {
  const usedMeshes = new Set<string>()
  const usedClouds = new Set<string>()
  const usedMaterials = new Set<string>()
  for (const n of Object.values(scene.nodes)) {
    if (n.kind === 'mesh') {
      usedMeshes.add(n.meshId)
      // The mesh an out-of-date texture was made for: the transfer reads it.
      if (n.textureMesh) usedMeshes.add(n.textureMesh)
      usedMaterials.add(n.materialId)
    } else if (n.kind === 'points') usedClouds.add(n.pointsId)
  }
  const meshes = Object.fromEntries(Object.entries(scene.meshes).filter(([id]) => usedMeshes.has(id)))
  const pointClouds = Object.fromEntries(Object.entries(scene.pointClouds).filter(([id]) => usedClouds.has(id)))
  const materials = Object.fromEntries(Object.entries(scene.materials).filter(([id]) => usedMaterials.has(id)))
  const usedTextures = new Set(
    Object.values(materials).flatMap((m) => [
      ...Object.values(m.maps),
      ...Object.values(m.paintLayers ?? {}).flatMap((set) => (set ? [set.base, ...set.layers.flatMap((l) => (l.mask ? [l.texture, l.mask] : [l.texture]))] : [])),
    ]),
  )
  // 2D canvases keep their layer textures too.
  for (const c of Object.values(scene.canvases ?? {})) for (const l of c.layers) usedTextures.add(l.texture)
  if (scene.environmentMap) usedTextures.add(scene.environmentMap)
  for (const n of Object.values(scene.nodes)) if (n.aiReference) usedTextures.add(n.aiReference)
  const textures = Object.fromEntries(Object.entries(scene.textures).filter(([id]) => usedTextures.has(id)))
  const animation = scene.animation ? pruneAnimation(scene.animation, new Set(Object.keys(scene.nodes))) : undefined
  const usedSkins = new Set(Object.values(scene.nodes).flatMap((n) => (n.kind === 'mesh' && n.skinId ? [n.skinId] : [])))
  const skins = scene.skins ? Object.fromEntries(Object.entries(scene.skins).filter(([id]) => usedSkins.has(id))) : undefined
  return { ...scene, meshes, pointClouds, materials, textures, ...(animation ? { animation } : {}), ...(skins ? { skins } : {}) }
}

export function updateNode<T extends SceneNode>(scene: Scene, id: string, patch: Partial<Omit<T, 'id' | 'kind' | 'children' | 'parentId'>>): Scene {
  const node = scene.nodes[id]
  if (!node) return scene
  return { ...scene, nodes: { ...scene.nodes, [id]: { ...node, ...patch } as SceneNode } }
}

export function setTransform(scene: Scene, id: string, transform: Partial<Transform>): Scene {
  const node = scene.nodes[id]
  if (!node) return scene
  return updateNode(scene, id, { transform: { ...node.transform, ...transform } })
}

export function putMesh(scene: Scene, id: string, mesh: MeshData): Scene {
  return { ...scene, meshes: { ...scene.meshes, [id]: mesh } }
}

export function putPointCloud(scene: Scene, id: string, cloud: PointCloudData): Scene {
  return { ...scene, pointClouds: { ...scene.pointClouds, [id]: cloud } }
}

export function putTexture(scene: Scene, texture: import('./types').TextureAsset): Scene {
  return { ...scene, textures: { ...scene.textures, [texture.id]: texture } }
}

export function putMaterial(scene: Scene, material: PbrMaterial): Scene {
  return { ...scene, materials: { ...scene.materials, [material.id]: material } }
}

export function updateMaterial(scene: Scene, id: string, patch: Partial<Omit<PbrMaterial, 'id'>>): Scene {
  const m = scene.materials[id]
  if (!m) return scene
  return putMaterial(scene, { ...m, ...patch })
}

/** True when `id` is `ancestorId` or inside it. */
export function isWithin(scene: Scene, id: string, ancestorId: string): boolean {
  let cur: string | null = id
  while (cur) {
    if (cur === ancestorId) return true
    cur = scene.nodes[cur]?.parentId ?? null
  }
  return false
}

/** Moves a node under a new parent (null = root). Refuses cycles. */
export function reparent(scene: Scene, id: string, parentId: string | null, index?: number): Scene {
  const node = scene.nodes[id]
  if (!node || (parentId && isWithin(scene, parentId, id))) return scene
  let next: Scene = scene
  if (node.parentId) {
    const oldParent = next.nodes[node.parentId]!
    next = { ...next, nodes: { ...next.nodes, [oldParent.id]: { ...oldParent, children: oldParent.children.filter((c) => c !== id) } } }
  } else {
    next = { ...next, rootIds: next.rootIds.filter((r) => r !== id) }
  }
  return addNode(next, next.nodes[id]!, parentId, index)
}

/** Node names are unique-ish for readability: "Cubo", "Cubo.001"… */
export function uniqueName(scene: Scene, base: string): string {
  const names = new Set(Object.values(scene.nodes).map((n) => n.name))
  if (!names.has(base)) return base
  for (let i = 1; ; i++) {
    const candidate = `${base}.${String(i).padStart(3, '0')}`
    if (!names.has(candidate)) return candidate
  }
}

export interface SceneStats {
  objects: number
  vertices: number
  triangles: number
  points: number
}

export function sceneStats(scene: Scene): SceneStats {
  let vertices = 0, triangles = 0, objects = 0, points = 0
  for (const n of Object.values(scene.nodes)) {
    objects++
    if (n.kind === 'mesh') {
      const m = scene.meshes[n.meshId]
      if (m) {
        vertices += m.positions.length / 3
        triangles += m.indices.length / 3
      }
    } else if (n.kind === 'points') {
      points += (scene.pointClouds[n.pointsId]?.positions.length ?? 0) / 3
    }
  }
  return { objects, vertices, triangles, points }
}

/**
 * Sub-scene with the given nodes (and their subtrees) as roots, keeping only the
 * meshes/materials they use. Used to store library assets.
 */
export function extractSubscene(scene: Scene, ids: readonly string[]): Scene {
  const keep = new Set<string>()
  for (const id of ids) {
    if (!scene.nodes[id]) continue
    keep.add(id)
    for (const d of descendants(scene, id)) keep.add(d)
  }
  const roots = ids.filter((id) => keep.has(id) && !(scene.nodes[id]!.parentId && keep.has(scene.nodes[id]!.parentId!)))
  const nodes: Record<string, SceneNode> = {}
  for (const id of keep) {
    const n = scene.nodes[id]!
    nodes[id] = roots.includes(id) ? { ...n, parentId: null } : n
  }
  return gc({ ...scene, nodes, rootIds: roots })
}

/**
 * Mesh nodes a mesh operation should act on: the ids themselves when they are meshes, and the
 * meshes inside groups (an imported or generated model usually arrives as a group). Unique, in order.
 */
export function meshTargets(scene: Scene, ids: readonly string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const add = (id: string) => {
    if (!seen.has(id) && scene.nodes[id]?.kind === 'mesh') {
      seen.add(id)
      out.push(id)
    }
  }
  for (const id of ids) {
    add(id)
    if (scene.nodes[id]?.kind !== 'mesh') descendants(scene, id).forEach(add)
  }
  return out
}

/**
 * The single mesh behind the active node (for one-object tools: sculpt, edit, texture, UVs):
 * the node itself, or the largest mesh inside it when it is a group.
 */
export function primaryMesh(scene: Scene, id: string | null): string | null {
  if (!id) return null
  const ids = meshTargets(scene, [id])
  if (ids.length <= 1) return ids[0] ?? null
  const tris = (nid: string) => {
    const n = scene.nodes[nid]
    return n?.kind === 'mesh' ? (scene.meshes[n.meshId]?.indices.length ?? 0) : 0
  }
  return ids.reduce((best, nid) => (tris(nid) > tris(best) ? nid : best))
}

/** True when a mesh node's textures were made for another version of its mesh (ADR 0035). */
export function textureOutOfDate(scene: Scene, nodeId: string | null | undefined): boolean {
  const n = nodeId ? scene.nodes[nodeId] : undefined
  if (!n || n.kind !== 'mesh' || !n.textureMesh || n.textureMesh === n.meshId) return false
  const before = scene.meshes[n.textureMesh]
  const now = scene.meshes[n.meshId]
  if (!before || !now) return false
  // Changes that keep the surface and its UVs (seams, vertex colours, polygroups) do not affect the texture.
  return !(before.positions === now.positions && before.indices === now.indices && before.uvs === now.uvs)
}
