import type { Command } from '../commands/command'
import type { Project } from '../project/types'

export interface HistoryEntry {
  /** Project state *before* the step. */
  project: Project
  labelKey: string
  labelParams?: Record<string, string | number>
  mergeKey?: string
  time: number
}

export interface HistoryState {
  present: Project
  past: HistoryEntry[]
  future: HistoryEntry[]
}

export const HISTORY_LIMIT = 200
export const MERGE_WINDOW_MS = 1000

export const createHistory = (project: Project): HistoryState => ({ present: project, past: [], future: [] })

/** Runs a command. Returns the same state object when the command changed nothing. */
export function execute(state: HistoryState, command: Command, now = Date.now()): HistoryState {
  const scene = command.apply(state.present.scene)
  if (scene === state.present.scene) return state

  const present: Project = { ...state.present, scene, updatedAt: new Date(now).toISOString() }
  const last = state.past[state.past.length - 1]
  const group = command.group
  const mergeKey = group ? `group:${group.key}` : command.mergeKey
  const merge =
    !!mergeKey && last?.mergeKey === mergeKey && state.future.length === 0 && (group !== undefined || now - last.time < MERGE_WINDOW_MS)

  if (merge) {
    // Keep the original "before" snapshot; just refresh the timestamp.
    const past = [...state.past.slice(0, -1), { ...last, time: now }]
    return { present, past, future: [] }
  }

  const entry: HistoryEntry = {
    project: state.present,
    labelKey: group?.labelKey ?? command.labelKey,
    labelParams: group ? group.labelParams : command.labelParams,
    mergeKey,
    time: now,
  }
  const past = [...state.past, entry].slice(-HISTORY_LIMIT)
  return { present, past, future: [] }
}

export function undo(state: HistoryState): HistoryState {
  const entry = state.past[state.past.length - 1]
  if (!entry) return state
  return {
    present: entry.project,
    past: state.past.slice(0, -1),
    future: [{ ...entry, project: state.present }, ...state.future],
  }
}

export function redo(state: HistoryState): HistoryState {
  const entry = state.future[0]
  if (!entry) return state
  return {
    present: entry.project,
    past: [...state.past, { ...entry, project: state.present }],
    future: state.future.slice(1),
  }
}

/** Replaces the whole project (open / new) and clears history. */
export const reset = (project: Project): HistoryState => createHistory(project)
