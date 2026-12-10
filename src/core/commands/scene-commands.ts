import { evaluateModifiers } from '@/geometry/modifiers'
import { createPrimitive, type PrimitiveKind } from '@/geometry/primitives'
import { createCameraNode, createGroupNode, createLightNode, createMaterial, createMeshNode, createProject, newId } from '../project/factory'
import { worldMatrix } from '../project/world'
import { composeTRS, invert, multiply, transformPositions } from '@/geometry/mesh/transform'
import { joinMeshes } from '@/geometry/mesh/join'
import { separatePieces, splitByLabels, type SeparateOptions } from '@/geometry/mesh/separate'
import {
  addNode, descendants, gc, putMaterial, putMesh, putPointCloud, putTexture, removeNodes, reparent, setTransform as setTransformOp, uniqueName,
  updateMaterial as updateMaterialOp, updateNode,
} from '../project/scene-ops'
import type { CameraNode, LightNode, PbrMaterial, PointsNode, Scene, SceneNode, Transform, Vec3 } from '../project/types'
import type { Command } from './command'

/** Default display names per primitive (localised by the caller). */
export function addPrimitive(kind: PrimitiveKind, name: string, position: Vec3 = [0, 0, 0]): Command {
  // Ids are created up-front so the command is deterministic (redo yields the same ids).
  const meshId = newId('mesh')
  const material = createMaterial({ name: `${name} material` })
  const baseNode = createMeshNode(name, meshId, material.id, {
    // Sit primitives on the grid, except the flat plane.
    position: [position[0], kind === 'plane' ? position[1] : position[1] + (kind === 'torus' ? 0.2 : 0.5), position[2]],
  })
  const mesh = createPrimitive(kind)

  return {
    labelKey: 'history.addObject',
    labelParams: { name },
    selectAfter: [baseNode.id],
    apply: (scene) => {
      const node = { ...baseNode, name: uniqueName(scene, name) }
      return addNode(putMaterial(putMesh(scene, meshId, mesh), material), node)
    },
  }
}

export function deleteNodes(ids: readonly string[]): Command {
  return { labelKey: 'history.delete', labelParams: { count: ids.length }, selectAfter: [], apply: (scene) => removeNodes(scene, ids) }
}

/** Texture ids a material uses (maps and paint layers). */
export function materialTextureIds(material: PbrMaterial): string[] {
  const ids = new Set<string>(Object.values(material.maps).filter((x): x is string => !!x))
  for (const set of Object.values(material.paintLayers ?? {})) {
    if (!set) continue
    ids.add(set.base)
    for (const l of set.layers) {
      ids.add(l.texture)
      if (l.mask) ids.add(l.mask)
    }
  }
  return [...ids]
}

/** Copy of a material with new ids for it and its textures (to move it between scenes). */
export function cloneMaterialWithTextures(material: PbrMaterial, textures: Readonly<Record<string, import('../project/types').TextureAsset>>): { material: PbrMaterial; textures: import('../project/types').TextureAsset[] } {
  const remap = new Map<string, string>()
  const copies: import('../project/types').TextureAsset[] = []
  for (const id of materialTextureIds(material)) {
    const tex = textures[id]
    if (!tex) continue
    const copy = { ...tex, id: newId('tex') }
    remap.set(id, copy.id)
    copies.push(copy)
  }
  const map = (id: string) => remap.get(id) ?? id
  const maps = Object.fromEntries(Object.entries(material.maps).map(([slot, id]) => [slot, id ? map(id) : id])) as PbrMaterial['maps']
  const paintLayers = material.paintLayers
    ? (Object.fromEntries(
        Object.entries(material.paintLayers).map(([slot, set]) => [
          slot,
          set && { ...set, base: map(set.base), layers: set.layers.map((l) => ({ ...l, texture: map(l.texture), ...(l.mask ? { mask: map(l.mask) } : {}) })) },
        ]),
      ) as PbrMaterial['paintLayers'])
    : undefined
  return { material: { ...material, id: newId('mat'), maps, ...(paintLayers ? { paintLayers } : {}) }, textures: copies }
}

/**
 * Library › material asset: puts a copy of the material (and its textures) on the given meshes.
 * Each mesh gets the same new material; the previous ones are dropped if nothing else uses them.
 */
export function applyLibraryMaterial(material: PbrMaterial, textures: Readonly<Record<string, import('../project/types').TextureAsset>>, nodeIds: readonly string[]): Command {
  const copy = cloneMaterialWithTextures(material, textures) // ids made once, so redo is identical
  return {
    labelKey: 'history.applyMaterial',
    labelParams: { name: material.name },
    apply: (scene) => {
      const meshes = nodeIds.filter((id) => scene.nodes[id]?.kind === 'mesh')
      if (!meshes.length) return scene
      let next = copy.textures.reduce((acc, tex) => putTexture(acc, tex), putMaterial(scene, copy.material))
      for (const id of meshes) next = updateNode<import('../project/types').MeshNode>(next, id, { materialId: copy.material.id })
      return gc(next)
    },
  }
}

/**
 * Paint & materials › New material: each mesh node gets its own new default material (duplicates
 * share their material until then). Materials no node uses any more are dropped.
 */
export function assignNewMaterials(nodeIds: readonly string[], materialName: (nodeName: string) => string): Command {
  // Ids are made here, not in apply(), so redo recreates the same materials.
  const created = nodeIds.map((id) => ({ id, material: createMaterial() }))
  return {
    labelKey: 'history.newMaterial',
    apply: (scene) => {
      let next = scene
      for (const { id, material } of created) {
        const node = next.nodes[id]
        if (node?.kind !== 'mesh') continue
        const named = { ...material, name: materialName(node.name) }
        next = updateNode<import('../project/types').MeshNode>(putMaterial(next, named), id, { materialId: named.id })
      }
      return next === scene ? scene : gc(next)
    },
  }
}

/** Duplicates nodes (with children). Mesh data is shared (immutable); materials too. */
export function duplicateNodes(scene: Scene, ids: readonly string[]): Command {
  // Skip ids whose ancestor is also being duplicated.
  const tops = ids.filter((id) => scene.nodes[id] && !ids.some((other) => other !== id && descendants(scene, other).includes(id)))
  const copies: { node: SceneNode; parentId: string | null }[] = []
  const map = new Map<string, string>()
  for (const top of tops) {
    for (const id of [top, ...descendants(scene, top)]) map.set(id, newId('node'))
  }
  for (const top of tops) {
    for (const id of [top, ...descendants(scene, top)]) {
      const src = scene.nodes[id]!
      const node = {
        ...src,
        id: map.get(id)!,
        name: src.name,
        children: [],
        transform: id === top ? { ...src.transform, position: [src.transform.position[0] + 0.5, src.transform.position[1], src.transform.position[2] + 0.5] as Vec3 } : src.transform,
      } as SceneNode
      copies.push({ node, parentId: id === top ? src.parentId : map.get(src.parentId!)! })
    }
  }
  const newTops = tops.map((t) => map.get(t)!)

  return {
    labelKey: 'history.duplicate',
    labelParams: { count: tops.length },
    selectAfter: newTops,
    apply: (s) => copies.reduce((acc, { node, parentId }) => addNode(acc, { ...node, name: uniqueName(acc, node.name) }, parentId), s),
  }
}

export function setTransform(id: string, transform: Partial<Transform>, mergeKey?: string): Command {
  return { labelKey: 'history.transform', mergeKey, apply: (scene) => setTransformOp(scene, id, transform) }
}

/** Several nodes in one step (gizmo on a multiple selection). */
export function setTransforms(items: readonly { id: string; transform: Partial<Transform> }[], mergeKey?: string): Command {
  return {
    labelKey: 'history.transform',
    mergeKey,
    apply: (scene) => items.reduce((acc, { id, transform }) => setTransformOp(acc, id, transform), scene),
  }
}

/** Point size (screen pixels) of a point cloud object. */
export function setPointSize(id: string, size: number, mergeKey?: string): Command {
  const value = Math.min(20, Math.max(1, size))
  return {
    labelKey: 'history.pointSize',
    ...(mergeKey ? { mergeKey } : {}),
    apply: (scene) => {
      const node = scene.nodes[id]
      return node?.kind === 'points' && node.pointSize !== value ? updateNode<PointsNode>(scene, id, { pointSize: value }) : scene
    },
  }
}

export function renameNode(id: string, name: string): Command {
  return {
    labelKey: 'history.rename',
    labelParams: { name },
    apply: (scene) => (scene.nodes[id]?.name === name ? scene : updateNode(scene, id, { name })),
  }
}

export function setVisibility(ids: readonly string[], visible: boolean): Command {
  return {
    labelKey: visible ? 'history.show' : 'history.hide',
    apply: (scene) => ids.reduce((acc, id) => (acc.nodes[id]?.visible === visible ? acc : updateNode(acc, id, { visible })), scene),
  }
}

export function updateMaterial(id: string, patch: Partial<Omit<PbrMaterial, 'id'>>, mergeKey?: string): Command {
  return { labelKey: 'history.material', mergeKey, apply: (scene) => updateMaterialOp(scene, id, patch) }
}

export function moveNode(id: string, parentId: string | null, index?: number): Command {
  return { labelKey: 'history.reparent', apply: (scene) => reparent(scene, id, parentId, index) }
}

/** Adds an empty group (optionally wrapping existing nodes). */
export function addGroup(name: string, childIds: readonly string[] = []): Command {
  const group = createGroupNode(name)
  return {
    labelKey: 'history.addObject',
    labelParams: { name },
    selectAfter: [group.id],
    apply: (scene) => {
      let next = addNode(scene, { ...group, name: uniqueName(scene, name) })
      for (const id of childIds) next = reparent(next, id, group.id)
      return next
    },
  }
}

/** Payload produced by importers: nodes (with hierarchy), meshes and materials. */
export interface ImportedContent {
  nodes: SceneNode[]
  meshes: Record<string, import('@/geometry/mesh/mesh-data').MeshData>
  /** Point clouds referenced by `points` nodes. */
  pointClouds?: Record<string, import('@/geometry/points/point-cloud').PointCloudData>
  materials: PbrMaterial[]
  /** Textures referenced by the materials' maps. */
  textures?: import('../project/types').TextureAsset[]
  /** Top-level imported node ids (selected after import). */
  rootIds: string[]
  /** Bone weights of imported skinned meshes (referenced by their skinId). */
  skins?: Record<string, import('../project/types').SkinData>
  /** Animations of the file, as clips of keys on the imported nodes (the first one joins the active clip). */
  animation?: { clips: import('../animation/clips').StoredClip[]; lastFrame: number }
}

/** Adds imported content as a single undo step. Nodes must be ordered parents-first. */
export function importContent(content: ImportedContent, fileName: string): Command {
  return {
    labelKey: 'history.import',
    labelParams: { name: fileName },
    selectAfter: content.rootIds,
    apply: (scene) => {
      let next = scene
      for (const [id, mesh] of Object.entries(content.meshes)) next = putMesh(next, id, mesh)
      for (const [id, cloud] of Object.entries(content.pointClouds ?? {})) next = putPointCloud(next, id, cloud)
      for (const tex of content.textures ?? []) next = putTexture(next, tex)
      for (const m of content.materials) next = putMaterial(next, m)
      if (content.skins && Object.keys(content.skins).length) next = { ...next, skins: { ...(next.skins ?? {}), ...content.skins } }
      if (content.animation?.clips.length) next = { ...next, animation: mergeImportedClips(next.animation, content.animation.clips) }
      for (const node of content.nodes) {
        next = addNode(next, { ...node, children: [], name: node.parentId ? node.name : uniqueName(next, node.name) }, node.parentId)
      }
      return next
    },
  }
}

/**
 * Keeps the image an AI model was generated from with it (as a texture asset referenced by its root
 * nodes), so "Texture with AI" can paint it later even when it came from a prompt.
 */
export function withAiReference(
  content: ImportedContent,
  image: { mime: string; data: Uint8Array } | null,
  textureName: string,
  prompt?: string,
): ImportedContent {
  if (!image && !prompt) return content
  const tex: import('../project/types').TextureAsset | null = image ? { id: newId('tex'), name: textureName, mime: image.mime, data: image.data } : null
  const roots = new Set(content.rootIds)
  const tag = { ...(tex ? { aiReference: tex.id } : {}), ...(prompt ? { aiPrompt: prompt } : {}) }
  return {
    ...content,
    nodes: content.nodes.map((n) => (roots.has(n.id) ? { ...n, ...tag } : n)),
    textures: tex ? [...(content.textures ?? []), tex] : (content.textures ?? []),
  }
}

/** Top-level ancestor of a node (where a model keeps its AI reference). */
function modelRoot(scene: Scene, nodeId: string): string {
  let id = nodeId
  for (let n = scene.nodes[id]; n?.parentId && scene.nodes[n.parentId]; n = scene.nodes[id]) id = n.parentId
  return id
}

/** The description of a node's model (itself or its nearest ancestor that has one). */
export function aiPromptOf(scene: Scene, nodeId: string | null): string | null {
  for (let id = nodeId; id; ) {
    const n = scene.nodes[id]
    if (!n) return null
    if (n.aiPrompt) return n.aiPrompt
    id = n.parentId
  }
  return null
}

/** Keeps a reference image (and the description it was drawn from) with the model of `nodeId`. */
export function setAiReference(nodeId: string, texture: import('../project/types').TextureAsset, prompt?: string): Command {
  return {
    labelKey: 'history.aiReference',
    apply: (scene) => {
      if (!scene.nodes[nodeId]) return scene
      const root = modelRoot(scene, nodeId)
      return updateNode(putTexture(scene, texture), root, { aiReference: texture.id, ...(prompt ? { aiPrompt: prompt } : {}) })
    },
  }
}

/** The AI reference image of a node or of its nearest ancestor that has one. */
export function aiReferenceOf(scene: Scene, nodeId: string | null): import('../project/types').TextureAsset | null {
  for (let id = nodeId; id; ) {
    const n = scene.nodes[id]
    if (!n) return null
    const tex = n.aiReference ? scene.textures[n.aiReference] : undefined
    if (tex) return tex
    id = n.parentId
  }
  return null
}

/** Base colour of untextured AI models: the grey of the "solid" view (shading.ts), a clay-like albedo. */
export const AI_CLAY_COLOR = '#bfc1c9'

/**
 * Untextured AI models come with a pure white material (albedo 1.0, brighter than any real surface),
 * which the lit view shows as a nearly flat white shape. Gives those materials a neutral clay grey;
 * materials with any texture or a colour of their own are kept.
 */
export function clayUntextured(content: ImportedContent): ImportedContent {
  const plainWhite = (m: PbrMaterial) => m.baseColor.toLowerCase() === '#ffffff' && Object.keys(m.maps).length === 0
  if (!content.materials.some(plainWhite)) return content
  return { ...content, materials: content.materials.map((m) => (plainWhite(m) ? { ...m, baseColor: AI_CLAY_COLOR } : m)) }
}

/**
 * Lifts (or lowers) imported content so its lowest point rests on the ground (y = 0): AI models
 * come centred on the origin, so half of them would sink below the grid. Only the root nodes move.
 */
export function restOnGround(content: ImportedContent): ImportedContent {
  const scene = importContent(content, '').apply(createProject().scene)
  let minY = Infinity
  for (const node of Object.values(scene.nodes)) {
    if (node.kind !== 'mesh') continue
    const mesh = scene.meshes[node.meshId]
    if (!mesh) continue
    const p = transformPositions(mesh.positions, worldMatrix(scene, node.id))
    for (let i = 1; i < p.length; i += 3) if (p[i]! < minY) minY = p[i]!
  }
  if (!Number.isFinite(minY) || Math.abs(minY) < 1e-6) return content
  return {
    ...content,
    nodes: content.nodes.map((n) => {
      if (n.parentId) return n
      const [x, y, z] = n.transform.position
      return { ...n, transform: { ...n.transform, position: [x, y - minY, z] as Vec3 } }
    }),
  }
}

/** World-space bounding box of imported content (meshes only); null when it has no geometry. */
export function contentBounds(content: ImportedContent): { min: Vec3; max: Vec3 } | null {
  return sceneBounds(importContent(content, '').apply(createProject().scene))
}

/** World-space bounds of a scene's meshes (hidden ones skipped), or null when it has none. */
export function sceneBounds(scene: Scene, opts: { visibleOnly?: boolean } = {}): { min: Vec3; max: Vec3 } | null {
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const node of Object.values(scene.nodes)) {
    if (node.kind !== 'mesh' || (opts.visibleOnly && !node.visible)) continue
    const mesh = scene.meshes[node.meshId]
    if (!mesh) continue
    const p = transformPositions(mesh.positions, worldMatrix(scene, node.id))
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = p[i + k]!
        if (v < min[k]!) min[k] = v
        if (v > max[k]!) max[k] = v
      }
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : null
}

/**
 * Places generated content for a style or a batch (B6.7): scales it uniformly (about the origin)
 * to `height` metres, rests it on the ground and, with `minX`, moves it so its left side starts
 * there (pieces of a batch go in a row). Returns the placed content and its final bounds.
 */
export function placeContent(content: ImportedContent, opts: { height: number | null; minX: number | null }): { content: ImportedContent; bounds: { min: Vec3; max: Vec3 } | null } {
  const b = contentBounds(content)
  if (!b) return { content, bounds: null }
  const h = b.max[1] - b.min[1]
  const s = opts.height && h > 1e-6 ? opts.height / h : 1
  const dx = opts.minX === null ? 0 : opts.minX - b.min[0] * s
  const dy = -b.min[1] * s
  const nodes = content.nodes.map((n) => {
    if (n.parentId) return n
    const [x, y, z] = n.transform.position
    const [sx, sy, sz] = n.transform.scale
    return { ...n, transform: { ...n.transform, position: [x * s + dx, y * s + dy, z * s] as Vec3, scale: [sx * s, sy * s, sz * s] as Vec3 } }
  })
  const bounds = {
    min: [b.min[0] * s + dx, 0, b.min[2] * s] as Vec3,
    max: [b.max[0] * s + dx, (b.max[1] - b.min[1]) * s, b.max[2] * s] as Vec3,
  }
  return { content: { ...content, nodes }, bounds }
}

/**
 * Scales imported content per world axis around the origin (generation notes, core/ai/notes):
 * root positions and scales. A rotated root cannot take a per-axis world scale without shearing,
 * so then the content scales uniformly (geometric mean) instead.
 */
export function scaleContentAxes(content: ImportedContent, scale: Vec3): ImportedContent {
  const rotated = content.nodes.some((n) => !n.parentId && n.transform.rotation.some((r) => Math.abs(r) > 1e-6))
  const k = rotated ? Math.cbrt(Math.abs(scale[0] * scale[1] * scale[2])) : 1
  const f: Vec3 = rotated ? [k, k, k] : scale
  if (f.every((v) => Math.abs(v - 1) < 1e-9)) return content
  return {
    ...content,
    nodes: content.nodes.map((n) => {
      if (n.parentId) return n
      const p = n.transform.position
      const s = n.transform.scale
      return { ...n, transform: { ...n.transform, position: [p[0] * f[0], p[1] * f[1], p[2] * f[2]] as Vec3, scale: [s[0] * f[0], s[1] * f[1], s[2] * f[2]] as Vec3 } }
    }),
  }
}

/** Project style (B6.7): which library style new AI generations use; null = none. */
export function setAiStyle(styleId: string | null): Command {
  return {
    labelKey: 'history.aiStyle',
    apply: (scene) => {
      if ((scene.aiStyleId ?? null) === styleId) return scene
      const { aiStyleId: _old, ...rest } = scene
      return styleId ? { ...rest, aiStyleId: styleId } : rest
    },
  }
}

/**
 * Turns a whole scene into importable content with fresh ids for nodes, meshes and
 * materials, so the same asset can be inserted many times without collisions.
 */
export function sceneToContent(scene: Scene): ImportedContent {
  const nodeIds = new Map(Object.keys(scene.nodes).map((id) => [id, newId('node')]))
  const meshIds = new Map(Object.keys(scene.meshes).map((id) => [id, newId('mesh')]))
  const cloudIds = new Map(Object.keys(scene.pointClouds).map((id) => [id, newId('pts')]))
  const materialIds = new Map(Object.keys(scene.materials).map((id) => [id, newId('mat')]))
  const textureIds = new Map(Object.keys(scene.textures).map((id) => [id, newId('tex')]))

  const nodes: SceneNode[] = []
  const walk = (ids: readonly string[]) => {
    for (const id of ids) {
      const n = scene.nodes[id]
      if (!n) continue
      const copy = {
        ...n,
        id: nodeIds.get(id)!,
        parentId: n.parentId ? (nodeIds.get(n.parentId) ?? null) : null,
        children: [],
        ...(n.kind === 'mesh' ? { meshId: meshIds.get(n.meshId)!, materialId: materialIds.get(n.materialId)! } : {}),
        ...(n.kind === 'points' ? { pointsId: cloudIds.get(n.pointsId)! } : {}),
        ...(n.aiReference ? { aiReference: textureIds.get(n.aiReference) } : {}),
      } as SceneNode
      nodes.push(copy)
      walk(n.children)
    }
  }
  walk(scene.rootIds)

  return {
    nodes,
    meshes: Object.fromEntries(Object.entries(scene.meshes).map(([id, m]) => [meshIds.get(id)!, m])),
    pointClouds: Object.fromEntries(Object.entries(scene.pointClouds).map(([id, c]) => [cloudIds.get(id)!, c])),
    materials: Object.values(scene.materials).map((m) => ({
      ...m,
      id: materialIds.get(m.id)!,
      maps: Object.fromEntries(Object.entries(m.maps).flatMap(([slot, tid]) => (textureIds.has(tid) ? [[slot, textureIds.get(tid)!]] : []))),
    })),
    textures: Object.values(scene.textures).map((tx) => ({ ...tx, id: textureIds.get(tx.id)! })),
    rootIds: scene.rootIds.map((id) => nodeIds.get(id)!).filter(Boolean),
  }
}

/**
 * Gives a mesh node new geometry. The node gets its own mesh id, so other nodes that
 * shared the old mesh (duplicates) are not affected; the old mesh is dropped if unused.
 */
/**
 * A textured mesh about to get a new mesh remembers the one its textures were made for (ADR 0035),
 * so the change can be detected and the texture transferred. Already remembered: kept as it is.
 */
function keepTextureMesh(scene: import('../project/types').Scene, node: import('../project/types').MeshNode): { textureMesh?: string } {
  if (node.textureMesh) return {}
  const maps = scene.materials[node.materialId]?.maps ?? {}
  return Object.values(maps).some(Boolean) ? { textureMesh: node.meshId } : {}
}

export function replaceNodeMesh(nodeId: string, mesh: import('@/geometry/mesh/mesh-data').MeshData, labelKey = 'history.editMesh'): Command {
  const meshId = newId('mesh')
  return {
    labelKey,
    apply: (scene) => {
      const node = scene.nodes[nodeId]
      if (!node || node.kind !== 'mesh') return scene
      return gc(updateNode<import('../project/types').MeshNode>(putMesh(scene, meshId, mesh), nodeId, { meshId, ...keepTextureMesh(scene, node) }))
    },
  }
}

/**
 * Applies an AI-textured version of a mesh node as one undo step: new geometry (with
 * UVs), a new material with its texture maps, and no modifiers (they were baked in).
 */
export function applyTexturedMesh(
  nodeId: string,
  mesh: import('@/geometry/mesh/mesh-data').MeshData,
  material: PbrMaterial,
  textures: readonly import('../project/types').TextureAsset[],
): Command {
  const meshId = newId('mesh')
  return {
    labelKey: 'history.aiTexture',
    selectAfter: [nodeId],
    apply: (scene) => {
      const node = scene.nodes[nodeId]
      if (!node || node.kind !== 'mesh') return scene
      let next = putMaterial(putMesh(scene, meshId, mesh), material)
      for (const tx of textures) next = putTexture(next, tx)
      const { modifiers: _baked, ...rest } = node
      // The textures were made for this mesh: changing it later marks them out of date (ADR 0035).
      next = { ...next, nodes: { ...next.nodes, [nodeId]: { ...rest, meshId, materialId: material.id, textureMesh: meshId } } }
      return gc(next)
    },
  }
}

/** Replaces a mesh node's modifier stack (merge key lets slider drags be one undo step). */
export function setModifiers(nodeId: string, modifiers: import('@/geometry/modifiers').Modifier[], mergeKey?: string): Command {
  return {
    labelKey: 'history.modifiers',
    mergeKey,
    apply: (scene) => {
      const node = scene.nodes[nodeId]
      if (!node || node.kind !== 'mesh') return scene
      return updateNode<import('../project/types').MeshNode>(scene, nodeId, { modifiers })
    },
  }
}

/** Bakes the modifier stack into the mesh and clears it. */
export function applyModifiers(nodeId: string): Command {
  return {
    labelKey: 'history.applyModifiers',
    apply: (scene) => {
      const node = scene.nodes[nodeId]
      if (!node || node.kind !== 'mesh' || !node.modifiers?.length) return scene
      const mesh = scene.meshes[node.meshId]
      if (!mesh) return scene
      const baked = evaluateModifiers(mesh, node.modifiers)
      const meshId = newId('mesh')
      return gc(updateNode<import('../project/types').MeshNode>(putMesh(scene, meshId, baked), nodeId, { meshId, modifiers: [], ...keepTextureMesh(scene, node) }))
    },
  }
}

/**
 * Adds LOD meshes next to a mesh node: "<name>_LOD1", "_LOD2"… with the same transform, material
 * and parent, hidden (the "_LODn" suffix is what game engines such as Unity group on import).
 */
export function addLodNodes(sourceId: string, lods: import('@/geometry/mesh/mesh-data').MeshData[]): Command {
  const ids = lods.map(() => ({ node: newId('node'), mesh: newId('mesh') }))
  return {
    labelKey: 'history.lods',
    labelParams: { count: lods.length },
    apply: (scene) => {
      const source = scene.nodes[sourceId]
      if (source?.kind !== 'mesh') return scene
      const siblings = source.parentId ? scene.nodes[source.parentId]!.children : scene.rootIds
      let index = siblings.indexOf(sourceId) + 1
      let next = scene
      lods.forEach((mesh, i) => {
        const node = { ...createMeshNode(`${source.name}_LOD${i + 1}`, ids[i]!.mesh, source.materialId, source.transform), id: ids[i]!.node, visible: false }
        next = addNode(putMesh(next, ids[i]!.mesh, mesh), { ...node, name: uniqueName(next, node.name) }, source.parentId, index++)
      })
      return next
    },
  }
}

/** New mesh object at the scene root (plugins, B17.1). Selects it. */
export function addMeshNode(mesh: import('@/geometry/mesh/mesh-data').MeshData, name: string, nodeId = newId('node')): Command {
  const meshId = newId('mesh')
  const material = createMaterial({ name: `${name} material` })
  return {
    labelKey: 'history.addObject',
    labelParams: { name },
    selectAfter: [nodeId],
    apply: (scene) => {
      const node = { ...createMeshNode(uniqueName(scene, name), meshId, material.id), id: nodeId }
      return addNode(putMaterial(putMesh(scene, meshId, mesh), material), node)
    },
  }
}

/**
 * New mesh next to `sourceId` with its transform (manual retopology, B10.3): same parent and
 * transform, so both share one local space. Selects nothing; returns its id in `selectAfter`.
 */
export function addSiblingMesh(
  sourceId: string,
  mesh: import('@/geometry/mesh/mesh-data').MeshData,
  name: string,
  nodeId = newId('node'),
  /**
   * A finished replacement of a textured source (quad remesh) takes the source's material and
   * remembers the source mesh as the one its textures were made for, so the texture can be
   * transferred to it (ADR 0035). Otherwise it gets a plain retopology material.
   */
  options: { inheritTexture?: boolean } = {},
): Command {
  const meshId = newId('mesh')
  const material = createMaterial({ name, baseColor: '#7cc8b0', roughness: 0.7 })
  return {
    labelKey: 'history.addRetopo',
    labelParams: { name },
    selectAfter: [nodeId],
    apply: (scene) => {
      const source = scene.nodes[sourceId]
      if (!source) return scene
      const siblings = source.parentId ? scene.nodes[source.parentId]!.children : scene.rootIds
      const inherited = options.inheritTexture && source.kind === 'mesh' ? keepTextureMesh(scene, { ...source, textureMesh: undefined }) : {}
      if (source.kind === 'mesh' && inherited.textureMesh) {
        const node = { ...createMeshNode(uniqueName(scene, name), meshId, source.materialId, source.transform), id: nodeId, textureMesh: source.textureMesh ?? source.meshId }
        return addNode(putMesh(scene, meshId, mesh), node, source.parentId, siblings.indexOf(sourceId) + 1)
      }
      const node = { ...createMeshNode(uniqueName(scene, name), meshId, material.id, source.transform), id: nodeId }
      return addNode(putMaterial(putMesh(scene, meshId, mesh), material), node, source.parentId, siblings.indexOf(sourceId) + 1)
    },
  }
}

/**
 * Puts textures into material slots of a mesh node (baking). The node gets its own copy of the
 * material when it is shared, so other objects keep their maps. One undo step.
 */
export function setMaterialMaps(
  nodeId: string,
  maps: { slot: import('../project/types').TextureSlot; texture: import('../project/types').TextureAsset }[],
  labelKey = 'history.bake',
  /** Material values to change in the same step (painting sets the factors its maps assume). */
  patch: Partial<Omit<PbrMaterial, 'id' | 'maps' | 'paintLayers'>> = {},
  /** Paint layers for some of the slots (their textures go in `extraTextures`). Other set slots lose their layers. */
  layers: { slot: import('../project/types').TextureSlot; set: import('../project/types').PaintLayerSet; extraTextures: import('../project/types').TextureAsset[] }[] = [],
): Command {
  const copyId = newId('mat')
  return {
    labelKey,
    selectAfter: [nodeId],
    apply: (scene) => {
      const node = scene.nodes[nodeId]
      if (!node || node.kind !== 'mesh') return scene
      const current = scene.materials[node.materialId]
      const shared = Object.values(scene.nodes).some((n) => n.id !== nodeId && n.kind === 'mesh' && n.materialId === node.materialId)
      const base = current ?? createMaterial({ name: `${node.name} material` })
      // A new map replaces the channel's paint layers unless new layers come with it.
      const paintLayers = { ...base.paintLayers }
      for (const m of maps) delete paintLayers[m.slot]
      for (const l of layers) paintLayers[l.slot] = l.set
      const material: PbrMaterial = {
        ...base,
        ...patch,
        id: shared || !current ? copyId : base.id,
        maps: { ...base.maps, ...Object.fromEntries(maps.map((m) => [m.slot, m.texture.id])) },
        ...(Object.keys(paintLayers).length ? { paintLayers } : { paintLayers: undefined }),
      }
      let next = putMaterial(scene, material)
      for (const m of maps) next = putTexture(next, m.texture)
      for (const l of layers) for (const tx of l.extraTextures) next = putTexture(next, tx)
      next = { ...next, nodes: { ...next.nodes, [nodeId]: { ...node, materialId: material.id } } }
      return gc(next)
    },
  }
}

/**
 * Puts textures made for the node's current mesh (texture transfer, ADR 0035): the mesh unwrapped
 * for them when `mesh` is given, the maps in the material, and the texture marked up to date.
 */
export function retextureMesh(
  nodeId: string,
  mesh: import('@/geometry/mesh/mesh-data').MeshData | null,
  maps: { slot: import('../project/types').TextureSlot; texture: import('../project/types').TextureAsset }[],
): Command {
  const meshId = newId('mesh')
  const setMaps = setMaterialMaps(nodeId, maps, 'history.textureTransfer')
  return {
    labelKey: 'history.textureTransfer',
    selectAfter: [nodeId],
    apply: (scene) => {
      const node = scene.nodes[nodeId]
      if (!node || node.kind !== 'mesh') return scene
      // Keep the old mesh alive (textureMesh) until the new maps are in, then point at the new one.
      let next = mesh ? updateNode<import('../project/types').MeshNode>(putMesh(scene, meshId, mesh), nodeId, { meshId, ...keepTextureMesh(scene, node) }) : scene
      next = setMaps.apply(next)
      const current = next.nodes[nodeId]
      if (!current || current.kind !== 'mesh') return next
      return gc(updateNode<import('../project/types').MeshNode>(next, nodeId, { textureMesh: current.meshId }))
    },
  }
}

/** Accepts the texture as it is on the changed mesh (no transfer): it stops being out of date. */
export function keepTexture(nodeId: string): Command {
  return {
    labelKey: 'history.textureKeep',
    apply: (scene) => {
      const node = scene.nodes[nodeId]
      if (!node || node.kind !== 'mesh' || !node.textureMesh) return scene
      return gc(updateNode<import('../project/types').MeshNode>(scene, nodeId, { textureMesh: node.meshId }))
    },
  }
}

/** Default intensities (three.js physical units) that read well at a few metres. */
const LIGHT_INTENSITY: Record<'directional' | 'point' | 'spot', number> = { directional: 3, point: 40, spot: 80 }

export function addLight(lightType: 'directional' | 'point' | 'spot', name: string, position: Vec3 = [2, 4, 3], intensity = LIGHT_INTENSITY[lightType]): Command {
  const node = { ...createLightNode(name, lightType, { position }), intensity }
  return {
    labelKey: 'history.addObject',
    labelParams: { name },
    selectAfter: [node.id],
    apply: (scene) => addNode(scene, { ...node, name: uniqueName(scene, name) }),
  }
}

export function addCamera(name: string, transform: Partial<Transform>, fov = 45): Command {
  const node = { ...createCameraNode(name, transform), fov }
  return {
    labelKey: 'history.addObject',
    labelParams: { name },
    selectAfter: [node.id],
    apply: (scene) => addNode(scene, { ...node, name: uniqueName(scene, name) }),
  }
}

/** Classic three-point lighting around `center` (key, fill and rim) in one group. */
export function addThreePointLights(names: { group: string; key: string; fill: string; rim: string }, center: Vec3 = [0, 0.5, 0], radius = 4): Command {
  const group = createGroupNode(names.group)
  const at = (angle: number, height: number): Vec3 => [center[0] + Math.sin(angle) * radius, center[1] + height, center[2] + Math.cos(angle) * radius]
  const key = { ...createLightNode(names.key, 'directional', { position: at(Math.PI / 4, radius * 0.8) }), intensity: 3 }
  const fill = { ...createLightNode(names.fill, 'directional', { position: at(-Math.PI / 3, radius * 0.4) }), intensity: 1 }
  const rim = { ...createLightNode(names.rim, 'directional', { position: at(Math.PI, radius * 0.9) }), intensity: 2.2 }
  return {
    labelKey: 'history.addObject',
    labelParams: { name: names.group },
    selectAfter: [group.id],
    apply: (scene) => {
      let s = addNode(scene, { ...group, name: uniqueName(scene, names.group) })
      for (const l of [key, fill, rim]) s = addNode(s, l, group.id)
      return s
    },
  }
}

/** Light settings (B13.1). The light type cannot change here: a new light of another type is a new object. */
export function updateLight(id: string, patch: Partial<Pick<LightNode, 'color' | 'intensity'>>, mergeKey?: string): Command {
  return {
    labelKey: 'history.light',
    ...(mergeKey ? { mergeKey } : {}),
    apply: (scene) => (scene.nodes[id]?.kind === 'light' ? updateNode<LightNode>(scene, id, patch) : scene),
  }
}

/** Lighting environment of the scene (B13.1): an equirectangular map, or null for the built-in studio. */
export function setEnvironmentMap(texture: import('../project/types').TextureAsset | null): Command {
  return {
    labelKey: 'history.environment',
    apply: (scene) => {
      if (!texture) {
        const { environmentMap: _, ...rest } = scene
        return gc(rest)
      }
      return gc({ ...putTexture(scene, texture), environmentMap: texture.id })
    },
  }
}

export function updateCamera(id: string, patch: Partial<Pick<CameraNode, 'fov'>>, mergeKey?: string): Command {
  const fov = patch.fov === undefined ? undefined : Math.min(150, Math.max(5, patch.fov))
  return {
    labelKey: 'history.camera',
    ...(mergeKey ? { mergeKey } : {}),
    apply: (scene) => (scene.nodes[id]?.kind === 'camera' && fov !== undefined ? updateNode<CameraNode>(scene, id, { fov }) : scene),
  }
}

/**
 * Modeling › Join: merges the selected meshes into the active one, in its local space and with
 * its material (the other objects' materials are dropped). Modifiers of every part are baked in
 * first. `weldDistance` > 0 also merges vertices of different parts that touch, so the joined
 * pieces become connected. Skinned meshes are left out. One undo step; the active object stays
 * selected.
 */
export function joinMeshNodes(activeId: string, ids: readonly string[], weldDistance = 0): Command {
  const meshId = newId('mesh')
  return {
    labelKey: 'history.join',
    labelParams: { n: ids.length },
    selectAfter: [activeId],
    apply: (scene) => {
      const active = scene.nodes[activeId]
      if (active?.kind !== 'mesh' || active.skinId) return scene
      const toLocal = invert(worldMatrix(scene, activeId))
      if (!toLocal) return scene
      // An ancestor of the active object cannot be removed without removing the active one.
      const ancestors = new Set<string>()
      for (let p = active.parentId; p; p = scene.nodes[p]?.parentId ?? null) ancestors.add(p)
      const others = ids.filter((id) => id !== activeId && !ancestors.has(id) && scene.nodes[id]?.kind === 'mesh' && !(scene.nodes[id] as import('../project/types').MeshNode).skinId)
      if (others.length === 0) return scene
      const parts = [activeId, ...others].flatMap((id) => {
        const node = scene.nodes[id] as import('../project/types').MeshNode
        const mesh = scene.meshes[node.meshId]
        if (!mesh) return []
        const baked = node.modifiers?.length ? evaluateModifiers(mesh, node.modifiers) : mesh
        return [{ mesh: baked, matrix: multiply(toLocal, worldMatrix(scene, id)) }]
      })
      const joined = joinMeshes(parts, weldDistance).mesh
      const withMesh = updateNode<import('../project/types').MeshNode>(putMesh(scene, meshId, joined), activeId, { meshId, modifiers: [] })
      // Children of a removed object move to the active object's parent, so nothing else disappears.
      let next = withMesh
      for (const id of others) for (const child of [...(next.nodes[id]?.children ?? [])]) next = reparent(next, child, active.parentId)
      return gc(removeNodes(next, others))
    },
  }
}

/** Pieces `separateMeshNode` would make of a mesh object (1 = it is a single piece; 0 = not separable). */
export function countPieces(scene: Scene, nodeId: string, options: SeparateOptions = {}): number {
  const node = scene.nodes[nodeId]
  if (node?.kind !== 'mesh' || node.skinId) return 0
  const mesh = scene.meshes[node.meshId]
  if (!mesh) return 0
  return separatePieces(node.modifiers?.length ? evaluateModifiers(mesh, node.modifiers) : mesh, options).length
}

/**
 * Modeling › Separate pieces: a mesh made of loose pieces (a generated pair of shoes) becomes one
 * object per piece, so each can be selected, moved and edited on its own. The object keeps the
 * largest piece; the others are new siblings right after it with the same rotation, scale, material
 * (textures and UVs still match) and AI data, named after it. Modifiers are baked in first.
 * Every piece gets its pivot at the centre of its own box. Skinned meshes are left alone. One undo
 * step; all the pieces end up selected.
 */
export function separateMeshNode(
  nodeId: string,
  /** `labels`: one part per triangle of the displayed mesh (Parts with AI, ADR 0045) instead of loose pieces. */
  options: SeparateOptions & { labels?: ArrayLike<number> } = {},
  newIds: readonly string[] = [],
): Command {
  const ids: string[] = [...newIds]
  const selected: string[] = [nodeId]
  return {
    labelKey: 'history.separate',
    selectAfter: selected,
    apply: (scene) => {
      const node = scene.nodes[nodeId]
      if (node?.kind !== 'mesh' || node.skinId) return scene
      const mesh = scene.meshes[node.meshId]
      if (!mesh) return scene
      const shown = node.modifiers?.length ? evaluateModifiers(mesh, node.modifiers) : mesh
      const pieces = options.labels ? splitByLabels(shown, options.labels, options) : separatePieces(shown, options)
      if (pieces.length < 2) return scene
      while (ids.length < pieces.length - 1) ids.push(newId('node'))
      // The original (largest piece) stays the active object.
      selected.splice(0, selected.length, ...ids.slice(0, pieces.length - 1), nodeId)
      // Each piece gets its own pivot: the centre of its box. Its vertices move by the offset and
      // the object moves back by the same amount, so nothing changes place.
      const local = composeTRS(node.transform)
      const centred = pieces.map((piece) => {
        const lo = [Infinity, Infinity, Infinity]
        const hi = [-Infinity, -Infinity, -Infinity]
        for (let i = 0; i < piece.positions.length; i++) {
          const v = piece.positions[i]!
          if (v < lo[i % 3]!) lo[i % 3] = v
          if (v > hi[i % 3]!) hi[i % 3] = v
        }
        const c = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2]
        const positions = new Float32Array(piece.positions.length)
        for (let i = 0; i < positions.length; i++) positions[i] = piece.positions[i]! - c[i % 3]!
        const p = transformPositions(new Float32Array(c), local)
        return { mesh: { ...piece, positions }, transform: { ...node.transform, position: [p[0]!, p[1]!, p[2]!] as Vec3 } }
      })
      const firstMesh = newId('mesh')
      let next = updateNode<import('../project/types').MeshNode>(putMesh(scene, firstMesh, centred[0]!.mesh), nodeId, { meshId: firstMesh, modifiers: [], transform: centred[0]!.transform })
      const siblings = () => (node.parentId ? next.nodes[node.parentId]!.children : next.rootIds)
      centred.slice(1).forEach((piece, i) => {
        const meshId = newId('mesh')
        const sibling: import('../project/types').MeshNode = {
          ...createMeshNode(uniqueName(next, node.name), meshId, node.materialId, piece.transform),
          id: ids[i]!,
          visible: node.visible,
          ...(node.textureMesh ? { textureMesh: node.textureMesh } : {}),
          ...(node.aiReference ? { aiReference: node.aiReference } : {}),
          ...(node.aiPrompt ? { aiPrompt: node.aiPrompt } : {}),
        }
        next = addNode(putMesh(next, meshId, piece.mesh), sibling, node.parentId, siblings().indexOf(nodeId) + 1 + i)
      })
      return gc(next)
    },
  }
}

/**
 * Imported clips: the first one's keys join the active clip (they are on new nodes, so nothing is
 * overwritten), the others are added as clips of their own. An empty scene takes the first clip's name.
 */
function mergeImportedClips(anim: import('../animation/animation').AnimationData | undefined, clips: readonly import('../animation/clips').StoredClip[]): import('../animation/animation').AnimationData {
  const base = anim ?? { tracks: {} }
  const [first, ...rest] = clips
  const fresh = !Object.keys(base.tracks).length && !(base.clips?.length) && !base.clipName
  return {
    ...base,
    tracks: { ...base.tracks, ...first!.tracks },
    ...(fresh ? { clipName: first!.name } : {}),
    ...(rest.length ? { clips: [...(base.clips ?? []), ...rest] } : {}),
  }
}
