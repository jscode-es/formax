import type { WorkspaceId } from '@/workspaces/registry'

/**
 * Central keymap. Keys are written as "Ctrl+Shift+Z", "Alt+A", "Delete", "F", "Num7"…
 * (modifiers in the order Ctrl, Alt, Shift). `workspace` limits a binding to one workspace.
 * Users can change or disable any binding from Settings › Shortcuts: overrides are keyed
 * by `bindingId` and applied with `setKeyOverrides` (see effectiveKeymap).
 */
export interface KeyBinding {
  keys: string
  command: string
  workspace?: WorkspaceId
  /** Only while mesh edit mode / sculpt mode is active (takes precedence over other bindings of the same keys). */
  when?: 'editMode' | 'sculptMode' | 'paintMode' | 'canvasMode' | 'weightMode'
}

/** State that decides which binding applies. */
export interface KeyContext {
  workspace: WorkspaceId
  editMode: boolean
  sculptMode?: boolean
  paintMode?: boolean
  canvasMode?: boolean
  weightMode?: boolean
}

export const KEYMAP: KeyBinding[] = [
  // History / project
  { keys: 'Ctrl+Z', command: 'edit.undo' },
  // Sculpt mode: strokes first, then the document history.
  { keys: 'Ctrl+Z', command: 'sculpt.undo', workspace: 'sculpt', when: 'sculptMode' },
  { keys: 'Ctrl+Y', command: 'sculpt.redo', workspace: 'sculpt', when: 'sculptMode' },
  { keys: 'Ctrl+Shift+Z', command: 'sculpt.redo', workspace: 'sculpt', when: 'sculptMode' },
  // Texture painting: strokes first, then the document history.
  { keys: 'Ctrl+Z', command: 'paint.undo', workspace: 'paint-materials', when: 'paintMode' },
  { keys: 'Ctrl+Y', command: 'paint.redo', workspace: 'paint-materials', when: 'paintMode' },
  { keys: 'Ctrl+Shift+Z', command: 'paint.redo', workspace: 'paint-materials', when: 'paintMode' },
  // Weight painting: strokes first, then the document history.
  { keys: 'Ctrl+Z', command: 'rigging.weightUndo', workspace: 'rigging', when: 'weightMode' },
  { keys: 'Ctrl+Y', command: 'rigging.weightRedo', workspace: 'rigging', when: 'weightMode' },
  { keys: 'Ctrl+Shift+Z', command: 'rigging.weightRedo', workspace: 'rigging', when: 'weightMode' },
  // Design 2D: strokes first, then the document history.
  { keys: 'Ctrl+Z', command: 'canvas2d.undo', workspace: 'design-2d', when: 'canvasMode' },
  { keys: 'Ctrl+Y', command: 'canvas2d.redo', workspace: 'design-2d', when: 'canvasMode' },
  { keys: 'Ctrl+Shift+Z', command: 'canvas2d.redo', workspace: 'design-2d', when: 'canvasMode' },
  { keys: 'Ctrl+Y', command: 'edit.redo' },
  { keys: 'Ctrl+Shift+Z', command: 'edit.redo' },
  { keys: 'Ctrl+N', command: 'project.new' },
  { keys: 'Ctrl+O', command: 'project.open' },
  { keys: 'Ctrl+S', command: 'project.save' },
  { keys: 'Ctrl+,', command: 'app.preferences' },
  { keys: 'Ctrl+Shift+P', command: 'view.commandPalette' },
  { keys: 'F1', command: 'help.docs' },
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
  { keys: 'Alt+Z', command: 'view.toggleXray' },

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
  // Join meshes (Blender's Ctrl+J toggles the bottom panel here).
  { keys: 'Ctrl+Shift+J', command: 'modeling.join', workspace: 'modeling' },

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

/** Stable identity of a default binding (a command can have several, e.g. redo). */
export const bindingId = (b: KeyBinding): string => `${b.command}|${b.workspace ?? ''}|${b.when ?? ''}|${b.keys}`

/** binding id → new keys ('' = disabled). */
export type KeyOverrides = Readonly<Record<string, string>>

export interface EffectiveBinding extends KeyBinding {
  id: string
  /** Keys before the user's override. */
  defaultKeys: string
  /** '' when the user disabled it. */
  disabled: boolean
}

/** The default keymap with the user's overrides applied (disabled bindings included, flagged). */
export function effectiveKeymap(overrides: KeyOverrides, base: readonly KeyBinding[] = KEYMAP): EffectiveBinding[] {
  return base.map((b) => {
    const id = bindingId(b)
    const o = overrides[id]
    return { ...b, id, defaultKeys: b.keys, keys: o ?? b.keys, disabled: o === '' }
  })
}

let active: EffectiveBinding[] = effectiveKeymap({})

/** Applies the user's overrides to the keymap used by findBinding (settings load/change). */
export function setKeyOverrides(overrides: KeyOverrides): void {
  active = effectiveKeymap(overrides)
}

/** Keymap in use (overrides applied, disabled bindings left out). */
export function getKeymap(): EffectiveBinding[] {
  return active.filter((b) => !b.disabled)
}

/**
 * Shortcut to show next to a command (menus, palette): its global binding, or the one of
 * `workspace`. `fallback` is used only for commands the keymap does not handle at all
 * (e.g. Alt+F4, handled by the OS), so a binding the user disabled shows nothing.
 */
export function shortcutFor(command: string, workspace?: WorkspaceId, fallback?: string): string | undefined {
  const all = active.filter((b) => b.command === command && !b.when)
  if (!all.length) return fallback
  const live = all.filter((b) => !b.disabled)
  return (live.find((b) => b.workspace === workspace) ?? live.find((b) => !b.workspace))?.keys
}

/** Every binding with its state, for the settings table. */
export function getKeymapWithDisabled(): EffectiveBinding[] {
  return active
}

/**
 * Bindings that would fire instead of (or together with) `target` if it used `keys`:
 * same keys and overlapping scope — global overlaps everything, a workspace only itself,
 * and mode-specific bindings only the same mode.
 */
export function keyConflicts(keymap: readonly EffectiveBinding[], target: EffectiveBinding, keys: string): EffectiveBinding[] {
  return keymap.filter(
    (b) =>
      b.id !== target.id &&
      !b.disabled &&
      b.keys === keys &&
      (b.when ?? '') === (target.when ?? '') &&
      (!b.workspace || !target.workspace || b.workspace === target.workspace),
  )
}

/** Keys that cannot be bound on their own (modifiers alone). */
export const isModifierOnly = (combo: string) => /(^|\+)(Control|Shift|Alt|Meta|AltGraph|OS)$/.test(combo)

/** Most specific binding first: edit-mode → workspace → global. Accepts a workspace id for convenience. */
export function findBinding(combo: string, context: KeyContext | WorkspaceId, keymap: readonly KeyBinding[] = getKeymap()): KeyBinding | undefined {
  const ctx: KeyContext = typeof context === 'string' ? { workspace: context, editMode: false } : context
  const matches = keymap.filter(
    (b) => b.keys === combo && (!b.when || (b.when === 'editMode' && ctx.editMode) || (b.when === 'sculptMode' && !!ctx.sculptMode) || (b.when === 'paintMode' && !!ctx.paintMode) || (b.when === 'canvasMode' && !!ctx.canvasMode) || (b.when === 'weightMode' && !!ctx.weightMode)),
  )
  return (
    matches.find((b) => b.when && b.workspace === ctx.workspace) ??
    matches.find((b) => !b.when && b.workspace === ctx.workspace) ??
    matches.find((b) => !b.workspace)
  )
}
