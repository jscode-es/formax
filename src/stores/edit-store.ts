import { create } from 'zustand'
import type { EditMesh, SelectMode } from '@/geometry/edit/edit-mesh'
import type { MeshData } from '@/geometry/mesh/mesh-data'

/**
 * Mesh edit mode state. `mesh` (polygons) is authoritative while editing; every edit is
 * also written to the document (replaceNodeMesh) so undo/redo work. When the document's
 * mesh changes for another reason (undo), the edit mesh is rebuilt from it.
 */
export type ElementId = number | string

interface EditState {
  active: boolean
  nodeId: string | null
  mode: SelectMode
  selection: ElementId[]
  mesh: EditMesh | null
  faceOfTriangle: Uint32Array | null
  /** MeshData we last wrote to the document (to detect external changes such as undo). */
  written: MeshData | null
}

export const useEditStore = create<EditState>(() => ({
  active: false,
  nodeId: null,
  mode: 'face',
  selection: [],
  mesh: null,
  faceOfTriangle: null,
  written: null,
}))
