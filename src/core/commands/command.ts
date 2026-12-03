import type { Scene } from '../project/types'

/**
 * A document edit. `apply` must be pure: it receives the current scene and returns
 * the next one (structural sharing), never mutating its input.
 */
export interface Command {
  /** i18n key shown in the history (e.g. "history.addPrimitive"). */
  labelKey: string
  labelParams?: Record<string, string | number>
  apply: (scene: Scene) => Scene
  /**
   * Consecutive commands with the same mergeKey within the merge window collapse into
   * one undo step (e.g. dragging a gizmo, scrubbing a number field).
   */
  mergeKey?: string
  /** Node ids to select after the command runs (e.g. the newly added object). */
  selectAfter?: string[]
  /**
   * Explicit group (e.g. one AI agent session): every command of the same group collapses
   * into a single undo step labelled with the group's label, with no time window.
   */
  group?: CommandGroup
}

export interface CommandGroup {
  key: string
  labelKey: string
  labelParams?: Record<string, string | number>
}
