import { createPrimitive, type PrimitiveKind } from '@/geometry/primitives'
import { createGroupNode, createMaterial, createMeshNode, newId } from '../project/factory'
import {
  addNode, descendants, putMaterial, putMesh, removeNodes, reparent, setTransform as setTransformOp, uniqueName,
  updateMaterial as updateMaterialOp, updateNode,
} from '../project/scene-ops'
import type { PbrMaterial, Scene, SceneNode, Transform, Vec3 } from '../project/types'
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
