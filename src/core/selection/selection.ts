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
