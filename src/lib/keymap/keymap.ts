import type { WorkspaceId } from '@/workspaces/registry'

/**
 * Central keymap. Keys are written as "Ctrl+Shift+Z", "Alt+A", "Delete", "F", "Num7"…
 * (modifiers in the order Ctrl, Alt, Shift). `workspace` limits a binding to one workspace.
 * TODO(B16.2): let users override bindings from Preferences.
 */
export interface KeyBinding {
  keys: string
  command: string
  workspace?: WorkspaceId
  /** Only while mesh edit mode / sculpt mode is active (takes precedence over other bindings of the same keys). */
  when?: 'editMode' | 'sculptMode'
}

/** State that decides which binding applies. */
export interface KeyContext {
  workspace: WorkspaceId
  editMode: boolean
  sculptMode?: boolean
}

export const KEYMAP: KeyBinding[] = [
  // History / project
  { keys: 'Ctrl+Z', command: 'edit.undo' },
  // Sculpt mode: strokes first, then the document history.
  { keys: 'Ctrl+Z', command: 'sculpt.undo', workspace: 'sculpt', when: 'sculptMode' },
  { keys: 'Ctrl+Y', command: 'sculpt.redo', workspace: 'sculpt', when: 'sculptMode' },
  { keys: 'Ctrl+Shift+Z', command: 'sculpt.redo', workspace: 'sculpt', when: 'sculptMode' },
  { keys: 'Ctrl+Y', command: 'edit.redo' },
  { keys: 'Ctrl+Shift+Z', command: 'edit.redo' },
  { keys: 'Ctrl+N', command: 'project.new' },
  { keys: 'Ctrl+O', command: 'project.open' },
  { keys: 'Ctrl+S', command: 'project.save' },
  { keys: 'Ctrl+,', command: 'app.preferences' },
  { keys: 'Ctrl+Shift+P', command: 'view.commandPalette' },
  { keys: 'F1', command: 'view.commandPalette' },
  { keys: 'Ctrl+Shift+S', command: 'project.saveAs' },
  { keys: 'Ctrl+I', command: 'io.import' },
  { keys: 'Ctrl+E', command: 'io.export' },

  // Layout (VS Code style)
  { keys: 'Ctrl+B', command: 'view.toggleLeftPanel' },
  { keys: 'Ctrl+J', command: 'view.toggleBottomPanel' },
  { keys: 'Ctrl+Alt+B', command: 'view.toggleRightPanel' },
  { keys: 'Ctrl+Shift+A', command: 'ai.toggleAssistant' },

  // Objects / selection
  { keys: 'Delete', command: 'edit.delete' },
  { keys: 'X', command: 'edit.delete' },
  { keys: 'Shift+D', command: 'edit.duplicate' },
  { keys: 'Ctrl+A', command: 'selection.all' },
  { keys: 'Alt+A', command: 'selection.none' },
  { keys: 'Ctrl+Shift+I', command: 'selection.invert' },

  // View
  { keys: 'F', command: 'view.frameSelection' },
  { keys: 'F11', command: 'view.fullscreen' },
  { keys: 'Num1', command: 'view.front' },
  { keys: 'Ctrl+Num1', command: 'view.back' },
  { keys: 'Num3', command: 'view.right' },
  { keys: 'Ctrl+Num3', command: 'view.left' },
  { keys: 'Num7', command: 'view.top' },
  { keys: 'Ctrl+Num7', command: 'view.bottom' },
  { keys: 'Num5', command: 'view.toggleProjection' },

  // Mesh edit mode (Blender-style)
  { keys: 'Tab', command: 'modeling.toggleEdit', workspace: 'modeling' },
  { keys: '1', command: 'selection.mode.vertex', workspace: 'modeling' },
  { keys: '2', command: 'selection.mode.edge', workspace: 'modeling' },
  { keys: '3', command: 'selection.mode.face', workspace: 'modeling' },
  { keys: 'E', command: 'modeling.extrude', workspace: 'modeling' },
  { keys: 'I', command: 'modeling.inset', workspace: 'modeling' },
  { keys: 'Ctrl+R', command: 'modeling.loopCut', workspace: 'modeling' },
  // Blender keys inside edit mode; outside it Ctrl+B keeps toggling the side bar.
  { keys: 'Ctrl+B', command: 'modeling.bevel', workspace: 'modeling', when: 'editMode' },
  { keys: 'K', command: 'modeling.knife', workspace: 'modeling', when: 'editMode' },

  // Modeling tools (Blender-style)
  { keys: 'W', command: 'modeling.tool.select', workspace: 'modeling' },
  { keys: 'G', command: 'modeling.tool.move', workspace: 'modeling' },
  { keys: 'R', command: 'modeling.tool.rotate', workspace: 'modeling' },
  { keys: 'S', command: 'modeling.tool.scale', workspace: 'modeling' },
]

/** Normalises a keyboard event to the keymap notation. */
export function comboFromEvent(e: KeyboardEvent): string {
  let key: string
  if (e.code.startsWith('Numpad') && /^Numpad\d$/.test(e.code)) key = `Num${e.code.slice(6)}`
  else if (e.key === ' ') key = 'Space'
  else if (e.key.length === 1) key = e.key.toUpperCase()
  else key = e.key
  const mods = [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : ''].filter(Boolean)
  // Shifted symbols already encode Shift in e.key for letters only; keep Shift for letters/named keys.
  return [...mods, key].join('+')
}

/** Most specific binding first: edit-mode → workspace → global. Accepts a workspace id for convenience. */
export function findBinding(combo: string, context: KeyContext | WorkspaceId): KeyBinding | undefined {
  const ctx: KeyContext = typeof context === 'string' ? { workspace: context, editMode: false } : context
  const matches = KEYMAP.filter(
    (b) => b.keys === combo && (!b.when || (b.when === 'editMode' && ctx.editMode) || (b.when === 'sculptMode' && !!ctx.sculptMode)),
  )
  return (
    matches.find((b) => b.when && b.workspace === ctx.workspace) ??
    matches.find((b) => !b.when && b.workspace === ctx.workspace) ??
    matches.find((b) => !b.workspace)
  )
}
