/**
 * UV editor controller (B7.2): islands of the active mesh (cached per mesh data), the island
 * selection and the edits, each one a document command so undo/redo work.
 */
import { replaceNodeMesh } from '@/core/commands/scene-commands'
import { primaryMesh } from '@/core/project/scene-ops'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { islandInfo, transformIslands, type IslandInfo, type IslandOp } from '@/geometry/uv/island-ops'
import { uvIslands } from '@/geometry/uv/unwrap'
import { useDocumentStore } from '@/stores/document-store'
import { useUvStore } from '@/stores/uv-store'

const cache = new WeakMap<MeshData, IslandInfo[]>()

export function islandsOf(mesh: MeshData | undefined): IslandInfo[] {
  if (!mesh?.uvs) return []
  let islands = cache.get(mesh)
  if (!islands) {
    islands = islandInfo(mesh, uvIslands(mesh))
    cache.set(mesh, islands)
  }
  return islands
}

function activeMesh(): { nodeId: string; mesh: MeshData } | null {
  const { history, selection } = useDocumentStore.getState()
  const id = primaryMesh(history.present.scene, selection.activeId)
  const node = id ? history.present.scene.nodes[id] : undefined
  const mesh = node?.kind === 'mesh' ? history.present.scene.meshes[node.meshId] : undefined
  return id && mesh ? { nodeId: id, mesh } : null
}

/** Selected islands that still exist on the active mesh. */
export function selectedIslands(nodeId: string | null, count: number): number[] {
  const s = useUvStore.getState()
  return s.nodeId === nodeId ? s.selected.filter((i) => i < count) : []
}

export function pickIsland(island: number | null, additive: boolean): void {
  const target = activeMesh()
  if (!target) return
  const current = selectedIslands(target.nodeId, islandsOf(target.mesh).length)
  const selected =
    island === null ? (additive ? current : []) : additive ? (current.includes(island) ? current.filter((i) => i !== island) : [...current, island]) : [island]
  useUvStore.setState({ nodeId: target.nodeId, selected })
}

export function applyIslandOp(op: IslandOp): void {
  const target = activeMesh()
  if (!target?.mesh.uvs) return
  const islands = islandsOf(target.mesh)
  const selected = selectedIslands(target.nodeId, islands.length)
  if (!selected.length) return
  const uvs = transformIslands(target.mesh.uvs, islands, selected, op)
  useDocumentStore.getState().execute(replaceNodeMesh(target.nodeId, { ...target.mesh, uvs }, 'history.uvEdit'))
}
