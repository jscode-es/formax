import { toast } from '@/lib/notify/toast'
import { replaceNodeMesh } from '@/core/commands/scene-commands'
import { primaryMesh } from '@/core/project/scene-ops'
import { edges, fromMeshData, parseEdge, selectionVertices, toMeshData, type EditMesh, type SelectMode, type Vec3 } from '@/geometry/edit/edit-mesh'
import { bevelEdges, connectVertices, deleteFaces, deleteVertices, extrudeFaces, insetFaces, loopCut, translateVertices } from '@/geometry/edit/edit-ops'
import { knifeCut } from '@/geometry/edit/knife'
import { coreEvents } from '@/core/events/emitter'
import i18n from '@/i18n'
import { useDocumentStore } from '@/stores/document-store'
import { useEditStore, type ElementId } from '@/stores/edit-store'
import { useOptionsStore } from '@/stores/options-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

/** Mesh edit mode controller (Tab). All edits are document commands, so they undo/redo. */
const doc = () => useDocumentStore.getState()
const edit = () => useEditStore.getState()

function meshOfNode(nodeId: string) {
  const scene = doc().history.present.scene
  const node = scene.nodes[nodeId]
  return node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
}

export function enterEditMode(): void {
  // A group (imported / generated model) edits its main mesh.
  const id = primaryMesh(doc().history.present.scene, doc().selection.activeId)
  const data = id ? meshOfNode(id) : undefined
  if (!id || !data) {
    toast.info(i18n.t('edit.selectMesh'))
    return
  }
  const mesh = fromMeshData(data)
  const tri = toMeshData(mesh)
  // Write the welded / quad version so picking maps 1:1 to the polygons.
  doc().execute(replaceNodeMesh(id, tri.mesh, 'history.enterEdit'))
  useEditStore.setState({ active: true, nodeId: id, mesh, faceOfTriangle: tri.faceOfTriangle, written: tri.mesh, selection: [] })
}

export function exitEditMode(): void {
  useEditStore.setState({ active: false, nodeId: null, mesh: null, faceOfTriangle: null, written: null, selection: [] })
}

export function toggleEditMode(): void {
  if (edit().active) exitEditMode()
  else enterEditMode()
}

export function setSelectMode(mode: SelectMode): void {
  const { mesh, mode: prev, selection } = edit()
  if (!mesh || mode === prev) return useEditStore.setState({ mode })
  // Convert the selection: keep the vertices it covers.
  const verts = new Set(selectionVertices(mesh, prev, selection))
  let next: ElementId[] = []
  if (mode === 'vertex') next = [...verts]
  else if (mode === 'edge') next = edges(mesh).filter((k) => parseEdge(k).every((v) => verts.has(v)))
  else next = mesh.faces.map((loop, f) => (loop.every((v) => verts.has(v)) ? f : -1)).filter((f) => f >= 0)
  useEditStore.setState({ mode, selection: next })
}

export function selectElement(id: ElementId | null, additive: boolean): void {
  const { selection } = edit()
  if (id === null) {
    if (!additive) useEditStore.setState({ selection: [] })
    return
  }
  if (!additive) return useEditStore.setState({ selection: [id] })
  useEditStore.setState({ selection: selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id] })
}

/** Rectangle selection of elements: replaces the selection, or adds to it. */
export function selectElements(ids: ElementId[], additive: boolean): void {
  const { selection } = edit()
  if (!additive) return useEditStore.setState({ selection: ids })
  const set = new Set(selection)
  useEditStore.setState({ selection: [...selection, ...ids.filter((id) => !set.has(id))] })
}

export function selectAllElements(): void {
  const { mesh, mode } = edit()
  if (!mesh) return
  const all: ElementId[] =
    mode === 'vertex' ? Array.from({ length: mesh.positions.length / 3 }, (_, i) => i) : mode === 'edge' ? edges(mesh) : mesh.faces.map((_, f) => f)
  useEditStore.setState({ selection: all })
}

/** Writes an edited mesh to the document (one undo step, or merged with `mergeKey`). */
function commit(mesh: EditMesh, labelKey: string, selection?: ElementId[], mergeKey?: string): void {
  const { nodeId } = edit()
  if (!nodeId) return
  const tri = toMeshData(mesh)
  const cmd = replaceNodeMesh(nodeId, tri.mesh, labelKey)
  // Update the edit store first so the document subscription sees `written` and does not rebuild.
  useEditStore.setState({ mesh, faceOfTriangle: tri.faceOfTriangle, written: tri.mesh, ...(selection ? { selection } : {}) })
  doc().execute(mergeKey ? { ...cmd, mergeKey } : cmd)
}

// ── Gizmo drag on the element selection ────────────────────────────────────
let dragBase: { key: string; mesh: EditMesh; verts: number[] } | null = null

/** Live translation from the edit gizmo; `delta` is in the object's local space, relative to drag start. */
export function translateSelection(delta: Vec3, dragId: string): void {
  const { mesh, mode, selection } = edit()
  if (!mesh) return
  if (!dragBase || dragBase.key !== dragId) dragBase = { key: dragId, mesh, verts: selectionVertices(mesh, mode, selection) }
  commit(translateVertices(dragBase.mesh, dragBase.verts, delta), 'history.moveElements', undefined, `edit-move:${dragId}`)
}

// ── Operations ─────────────────────────────────────────────────────────────
const option = (key: string, fallback: number) => Number(useOptionsStore.getState().values[`modeling.${key}`] ?? fallback)

function requireFaces(): number[] | null {
  const { mesh, mode, selection } = edit()
  if (!mesh) return null
  const faces = mode === 'face' ? selection.map(Number) : []
  if (!faces.length) {
    toast.info(i18n.t('edit.selectFaces'))
    return null
  }
  return faces
}

export function extrude(): void {
  const faces = requireFaces()
  if (!faces) return
  const { mesh, faces: next } = extrudeFaces(edit().mesh!, faces, option('extrudeDistance', 0.25))
  commit(mesh, 'history.extrude', next)
}

export function inset(): void {
  const faces = requireFaces()
  if (!faces) return
  const { mesh, faces: next } = insetFaces(edit().mesh!, faces, option('insetAmount', 0.2))
  commit(mesh, 'history.inset', next)
}

export function loopCutSelected(): void {
  const { mesh, mode, selection } = edit()
  if (!mesh) return
  const edge = mode === 'edge' ? String(selection[0] ?? '') : ''
  if (!edge) {
    toast.info(i18n.t('edit.selectEdge'))
    return
  }
  const out = loopCut(mesh, edge)
  if (!out.edges.length) {
    toast.info(i18n.t('edit.loopCutNotQuads'))
    return
  }
  commit(out.mesh, 'history.loopCut', out.edges)
}

/** Ctrl+B: bevels the selected edges (edge mode), the edges inside a vertex selection, or the edges of selected faces. */
export function bevel(): void {
  const { mesh, mode, selection } = edit()
  if (!mesh) return
  let keys: string[] = []
  if (mode === 'edge') keys = selection.map(String)
  else if (mode === 'vertex') {
    const set = new Set(selection.map(Number))
    keys = edges(mesh).filter((k) => parseEdge(k).every((v) => set.has(v)))
  } else {
    const set = new Set<string>()
    for (const f of selection.map(Number)) {
      const loop = mesh.faces[f]
      loop?.forEach((v, i) => set.add([v, loop[(i + 1) % loop.length]!].sort((a, b) => a - b).join('_')))
    }
    keys = [...set]
  }
  if (!keys.length) {
    toast.info(i18n.t('edit.selectEdgesBevel'))
    return
  }
  const out = bevelEdges(mesh, keys, option('bevelWidth', 0.1), option('bevelSegments', 1))
  if (!out.faces.length) {
    toast.info(i18n.t('edit.bevelNothing'))
    return
  }
  // Select the new strips (face mode) so they can be extruded / insetted next.
  if (edit().mode !== 'face') setSelectMode('face')
  commit(out.mesh, 'history.bevel', out.faces)
}

/**
 * K: knife. With two or more vertices selected it cuts faces between them in the order they
 * were picked; otherwise it starts drawing a cut line in the viewport.
 */
export function knife(): void {
  const { mesh, mode, selection } = edit()
  if (!mesh) return
  if (mode !== 'vertex' || selection.length < 2) {
    coreEvents.emit('viewport:knife', {})
    return
  }
  const out = connectVertices(mesh, selection.map(Number))
  if (!out.edges.length) {
    toast.info(i18n.t('edit.knifeNothing'))
    return
  }
  setSelectMode('edge')
  commit(out.mesh, 'history.knife', out.edges)
}

/** The viewport finished a knife line: cut along it (path in NDC, `mvp` of the edited object). */
export function knifeAlong(path: [number, number][], mvp: number[], view?: { eye?: [number, number, number]; dir?: [number, number, number] }): void {
  const { mesh } = edit()
  if (!mesh) return
  const out = knifeCut(mesh, mvp, path, view)
  if (!out.edges.length) {
    toast.info(i18n.t('edit.knifeLineNothing'))
    return
  }
  setSelectMode('edge')
  commit(out.mesh, 'history.knife', out.edges)
}

export function deleteSelection(): void {
  const { mesh, mode, selection } = edit()
  if (!mesh || !selection.length) return
  const next = mode === 'face' ? deleteFaces(mesh, selection.map(Number)) : deleteVertices(mesh, selectionVertices(mesh, mode, selection))
  if (!next.faces.length) {
    toast.info(i18n.t('edit.cantDeleteAll'))
    return
  }
  commit(next, 'history.deleteElements', [])
}

useWorkspaceStore.subscribe((s) => {
  if (s.active !== 'modeling' && edit().active) exitEditMode()
})

// Keep the edit mesh in sync with undo/redo, and leave edit mode if the node disappears.
useDocumentStore.subscribe((s, prev) => {
  if (s.history.present.scene === prev.history.present.scene) return
  const { active, nodeId, written } = edit()
  if (!active || !nodeId) return
  const data = meshOfNode(nodeId)
  if (!data) return exitEditMode()
  if (data === written) return
  const mesh = fromMeshData(data)
  useEditStore.setState({ mesh, faceOfTriangle: toMeshData(mesh).faceOfTriangle, written: data, selection: [] })
})
