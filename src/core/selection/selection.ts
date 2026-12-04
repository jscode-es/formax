import type { Scene } from '../project/types'

export interface Selection {
  ids: readonly string[]
  /** Last clicked / primary node (properties panel, gizmo pivot). */
  activeId: string | null
}

export const emptySelection: Selection = { ids: [], activeId: null }

export type SelectMode = 'replace' | 'add' | 'toggle'

export function select(sel: Selection, id: string | null, mode: SelectMode = 'replace'): Selection {
  if (id === null) return mode === 'replace' ? emptySelection : sel
  if (mode === 'replace') return { ids: [id], activeId: id }
  if (mode === 'add') return sel.ids.includes(id) ? { ...sel, activeId: id } : { ids: [...sel.ids, id], activeId: id }
  // toggle
  if (sel.ids.includes(id)) {
    const ids = sel.ids.filter((x) => x !== id)
    return { ids, activeId: sel.activeId === id ? (ids[ids.length - 1] ?? null) : sel.activeId }
  }
  return { ids: [...sel.ids, id], activeId: id }
}

/** Several ids at once (rectangle selection): replace, or add to the current selection. Empty + replace clears. */
export function selectMany(sel: Selection, ids: readonly string[], mode: 'replace' | 'add' = 'replace'): Selection {
  if (mode === 'replace') return { ids: [...ids], activeId: ids[ids.length - 1] ?? null }
  const added = ids.filter((id) => !sel.ids.includes(id))
  if (!added.length) return sel
  return { ids: [...sel.ids, ...added], activeId: added[added.length - 1]! }
}

export const selectAll = (scene: Scene): Selection => {
  const ids = Object.keys(scene.nodes)
  return { ids, activeId: ids[ids.length - 1] ?? null }
}

export function invertSelection(sel: Selection, scene: Scene): Selection {
  const ids = Object.keys(scene.nodes).filter((id) => !sel.ids.includes(id))
  return { ids, activeId: ids[ids.length - 1] ?? null }
}

/** Removes ids that no longer exist (after undo, delete…). Returns the same object if nothing changed. */
export function pruneSelection(sel: Selection, scene: Scene): Selection {
  const ids = sel.ids.filter((id) => scene.nodes[id])
  if (ids.length === sel.ids.length) return sel
  return { ids, activeId: sel.activeId && scene.nodes[sel.activeId] ? sel.activeId : (ids[ids.length - 1] ?? null) }
}
