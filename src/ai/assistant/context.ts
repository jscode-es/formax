import type { Scene } from '@/core/project/types'
import type { AssistantContext, SelectedInfo } from './types'

/** Pure: what the assistant knows about the current document. */
export function buildContext(input: {
  scene: Scene
  activeId: string | null
  workspace: string
  dirty: boolean
  shapeModelReady: boolean | null
  textureModelReady: boolean | null
}): AssistantContext {
  const { scene } = input
  let triangles = 0
  let points = 0
  for (const n of Object.values(scene.nodes)) {
    if (n.kind === 'mesh') triangles += (scene.meshes[n.meshId]?.indices.length ?? 0) / 3
    else if (n.kind === 'points') points += (scene.pointClouds[n.pointsId]?.positions.length ?? 0) / 3
  }
  const node = input.activeId ? scene.nodes[input.activeId] : undefined
  let selection: SelectedInfo | null = null
  if (node) {
    selection = { id: node.id, kind: node.kind, name: node.name }
    if (node.kind === 'mesh') {
      const mesh = scene.meshes[node.meshId]
      const material = scene.materials[node.materialId]
      selection = {
        ...selection,
        triangles: (mesh?.indices.length ?? 0) / 3,
        vertices: (mesh?.positions.length ?? 0) / 3,
        hasUvs: !!mesh?.uvs,
        hasTexture: !!material && Object.keys(material.maps).length > 0,
        modifiers: node.modifiers?.filter((m) => m.enabled).length ?? 0,
      }
    } else if (node.kind === 'points') {
      const cloud = scene.pointClouds[node.pointsId]
      selection = { ...selection, points: (cloud?.positions.length ?? 0) / 3, hasColors: !!cloud?.colors }
    }
  }
  return {
    workspace: input.workspace,
    objects: Object.keys(scene.nodes).length,
    triangles,
    points,
    selection,
    dirty: input.dirty,
    shapeModelReady: input.shapeModelReady,
    textureModelReady: input.textureModelReady,
  }
}
