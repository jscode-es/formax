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
}

export const KEYMAP: KeyBinding[] = [
  // History / project
  { keys: 'Ctrl+Z', command: 'edit.undo' },
  { keys: 'Ctrl+Y', command: 'edit.redo' },
  { keys: 'Ctrl+Shift+Z', command: 'edit.redo' },
  { keys: 'Ctrl+N', command: 'project.new' },
  { keys: 'Ctrl+O', command: 'project.open' },
  { keys: 'Ctrl+S', command: 'project.save' },
  { keys: 'Ctrl+Shift+S', command: 'project.saveAs' },
  { keys: 'Ctrl+I', command: 'io.import' },
  { keys: 'Ctrl+E', command: 'io.export' },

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

export function findBinding(combo: string, workspace: WorkspaceId): KeyBinding | undefined {
  return (
    KEYMAP.find((b) => b.keys === combo && b.workspace === workspace) ?? KEYMAP.find((b) => b.keys === combo && !b.workspace)
  )
}
