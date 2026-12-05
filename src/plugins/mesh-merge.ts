import { computeNormals, type MeshData } from '@/geometry/mesh/mesh-data'
import type { PluginMesh } from './protocol'

const sameIndices = (a: Uint32Array, b: Uint32Array) => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * The mesh a plugin's replaceMesh produces (B17.1). A plugin that only moves vertices must not
 * cost the model its texture: with the same vertex count, the UVs and colours it leaves out are
 * kept, and with the same triangles also seams, polygroups and quads. Normals the plugin does not
 * give are recomputed for the new shape.
 */
export function mergePluginMesh(original: MeshData | undefined, incoming: PluginMesh): MeshData {
  const sameVertices = !!original && original.positions.length === incoming.positions.length
  const sameTopology = sameVertices && sameIndices(original!.indices, incoming.indices)
  const uvs = incoming.uvs ?? (sameVertices ? original!.uvs : undefined)
  const colors = incoming.colors ?? (sameVertices ? original!.colors : undefined)
  const merged: MeshData = {
    positions: incoming.positions,
    indices: incoming.indices,
    ...(uvs ? { uvs } : {}),
    ...(colors ? { colors } : {}),
    ...(sameVertices && original!.seams ? { seams: original!.seams } : {}),
    ...(sameTopology && original!.polygroups ? { polygroups: original!.polygroups } : {}),
    ...(sameTopology && original!.quads ? { quads: original!.quads } : {}),
  }
  return { ...merged, normals: incoming.normals ?? computeNormals(merged) }
}

/** What a plugin's getMesh returns: positions, triangles and the per-vertex attributes there are. */
export function meshForPlugin(mesh: MeshData): PluginMesh {
  return {
    positions: mesh.positions,
    indices: mesh.indices,
    ...(mesh.normals ? { normals: mesh.normals } : {}),
    ...(mesh.uvs ? { uvs: mesh.uvs } : {}),
    ...(mesh.colors ? { colors: mesh.colors } : {}),
  }
}
