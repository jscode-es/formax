import { create } from 'zustand'
import type { Command } from '@/core/commands/command'
import { coreEvents } from '@/core/events/emitter'
import { createHistory, execute as runCommand, redo as redoStep, undo as undoStep, type HistoryState } from '@/core/history/history'
import { createProject } from '@/core/project/factory'
import { sceneStats } from '@/core/project/scene-ops'
import type { Project, Scene } from '@/core/project/types'
import {
  emptySelection, invertSelection as invertSel, pruneSelection, select as selectOp, selectAll as selectAllOp, selectMany as selectManyOp,
  type SelectMode, type Selection,
} from '@/core/selection/selection'
import { useSceneStore } from './scene-store'

interface DocumentState {
  history: HistoryState
  selection: Selection
  /** Project as last saved/opened; `present !== saved` means unsaved changes. */
  saved: Project
  /** File on disk for the current project (null = never saved). */
  filePath: string | null

  execute: (command: Command) => void
  /** Active command group (AI agent session): its commands become one undo step. */
  group: import('@/core/commands/command').CommandGroup | null
  setGroup: (group: import('@/core/commands/command').CommandGroup | null) => void
  undo: () => void
  redo: () => void
  newProject: () => void
  /** Replace the document (open file). */
  load: (project: Project, filePath: string | null) => void
  /** After a successful save: remember the file and clear the dirty flag. */
  markSaved: (filePath: string, name: string) => void
  /**
   * Gives the project a new id everywhere (present, saved and every undo step), keeping undo and
   * the dirty flag: "Save as" makes a separate project with its own library (ADR 0037).
   */
  reassignId: (id: string) => void

  select: (id: string | null, mode?: SelectMode) => void
  selectMany: (ids: readonly string[], mode?: 'replace' | 'add') => void
  selectAll: () => void
  clearSelection: () => void
  invertSelection: () => void
}

/** New projects start empty. */
const initial = createProject()

export const useDocumentStore = create<DocumentState>((set, get) => ({
  history: createHistory(initial),
  selection: emptySelection,
  saved: initial,
  filePath: null,

  group: null,
  setGroup: (group) => set({ group }),
  execute: (raw) => {
    const { history, selection, group } = get()
    const command = group && !raw.group ? { ...raw, group } : raw
    const next = runCommand(history, command)
    if (next === history) return
    const sel = command.selectAfter
      ? { ids: command.selectAfter, activeId: command.selectAfter[command.selectAfter.length - 1] ?? null }
      : pruneSelection(selection, next.present.scene)
    set({ history: next, selection: sel })
    coreEvents.emit('history:changed', { labelKey: command.labelKey })
  },
  undo: () => {
    const { history, selection } = get()
    const next = undoStep(history)
    if (next === history) return
    set({ history: next, selection: pruneSelection(selection, next.present.scene) })
    coreEvents.emit('history:changed', { labelKey: null })
  },
  redo: () => {
    const { history, selection } = get()
    const next = redoStep(history)
    if (next === history) return
    set({ history: next, selection: pruneSelection(selection, next.present.scene) })
    coreEvents.emit('history:changed', { labelKey: null })
  },
  newProject: () => {
    const project = createProject()
    set({ history: createHistory(project), selection: emptySelection, saved: project, filePath: null })
  },
  load: (project, filePath) => set({ history: createHistory(project), selection: emptySelection, saved: project, filePath }),
  markSaved: (filePath, name) =>
    set((s) => {
      // Renaming keeps undo history: the name is project metadata, not a scene edit.
      const present = { ...s.history.present, name }
      return { history: { ...s.history, present }, saved: present, filePath }
    }),

  reassignId: (id) =>
    set((s) => {
      const present = { ...s.history.present, id }
      const saved = s.saved === s.history.present ? present : { ...s.saved, id }
      const remap = (entries: typeof s.history.past) => entries.map((e) => ({ ...e, project: { ...e.project, id } }))
      return { history: { present, past: remap(s.history.past), future: remap(s.history.future) }, saved }
    }),

  select: (id, mode) => set((s) => ({ selection: selectOp(s.selection, id, mode) })),
  selectMany: (ids, mode) => set((s) => ({ selection: selectManyOp(s.selection, ids, mode) })),
  selectAll: () => set((s) => ({ selection: selectAllOp(s.history.present.scene) })),
  clearSelection: () => set({ selection: emptySelection }),
  invertSelection: () => set((s) => ({ selection: invertSel(s.selection, s.history.present.scene) })),
}))

/** Convenience selectors. */
export const selectScene = (s: DocumentState): Scene => s.history.present.scene
export const selectProject = (s: DocumentState): Project => s.history.present
export const selectCanUndo = (s: DocumentState) => s.history.past.length > 0
export const selectCanRedo = (s: DocumentState) => s.history.future.length > 0
export const selectDirty = (s: DocumentState) => s.history.present !== s.saved

/** Non-React access for commands and the engine. */
export const getScene = () => selectScene(useDocumentStore.getState())

// Keep status-bar stats in sync with the document.
useDocumentStore.subscribe((state, prev) => {
  if (state.history.present.scene === prev.history.present.scene && state.selection === prev.selection) return
  const stats = sceneStats(state.history.present.scene)
  useSceneStore.getState().setStats({
    objects: stats.objects,
    vertices: stats.vertices,
    faces: stats.triangles,
    points: stats.points,
    selected: state.selection.ids.length,
  })
})
