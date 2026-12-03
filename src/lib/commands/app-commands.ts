import { addPrimitive, deleteNodes, duplicateNodes } from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import type { PrimitiveKind } from '@/geometry/primitives'
import i18n from '@/i18n'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { useLayoutStore } from '@/stores/layout-store'
import { useToolStore } from '@/stores/tool-store'

/**
 * App-level command registry used by menus, toolbars, shortcuts and (later) the command palette.
 * Each feature block registers its handlers with `registerCommand`. Unknown ids are logged so
 * UI can be wired before the feature exists — see docs/progress.md.
 */
type Handler = () => void
const handlers = new Map<string, Handler>()

export function registerCommand(id: string, handler: Handler): void {
  handlers.set(id, handler)
}

export function hasCommand(id: string): boolean {
  return handlers.has(id)
}

export function executeCommand(id: string): void {
  const handler = handlers.get(id)
  if (handler) handler()
  else console.info(`[commands] "${id}" not implemented yet`)
}

const doc = () => useDocumentStore.getState()

// ── App / view ─────────────────────────────────────────────────────────────
registerCommand('app.quit', () => window.formax?.window.close())
registerCommand('view.toggleLeftPanel', () => useLayoutStore.getState().togglePanel('left'))
registerCommand('view.toggleBottomPanel', () => useLayoutStore.getState().togglePanel('bottom'))
registerCommand('view.toggleRightPanel', () => useLayoutStore.getState().togglePanel('right'))
registerCommand('ai.toggleAssistant', () => useLayoutStore.getState().togglePanel('assistant'))
registerCommand('view.library', () => {
  const layout = useLayoutStore.getState()
  layout.setSidebarView('library')
  if (!layout.panels.left) layout.togglePanel('left')
})
registerCommand('view.fullscreen', () => {
  if (document.fullscreenElement) void document.exitFullscreen()
  else void document.documentElement.requestFullscreen()
})

registerCommand('view.frameSelection', () => coreEvents.emit('viewport:frame', { nodeIds: doc().selection.ids }))
for (const preset of ['front', 'back', 'right', 'left', 'top', 'bottom'] as const) {
  registerCommand(`view.${preset}`, () => coreEvents.emit('viewport:view', { preset }))
}
registerCommand('view.toggleProjection', () => coreEvents.emit('viewport:projection', {}))

// ── Tools ──────────────────────────────────────────────────────────────────
for (const tool of ['select', 'move', 'rotate', 'scale']) {
  registerCommand(`modeling.tool.${tool}`, () => useToolStore.getState().setTool('modeling', tool))
}

// ── Project / history ──────────────────────────────────────────────────────
registerCommand('project.new', () => doc().newProject())
registerCommand('edit.undo', () => doc().undo())
registerCommand('edit.redo', () => doc().redo())

// ── Selection ──────────────────────────────────────────────────────────────
registerCommand('selection.all', () => doc().selectAll())
registerCommand('selection.none', () => doc().clearSelection())
registerCommand('selection.invert', () => doc().invertSelection())

// ── Objects ────────────────────────────────────────────────────────────────
registerCommand('edit.delete', () => {
  const { ids } = doc().selection
  if (ids.length) doc().execute(deleteNodes(ids))
})
registerCommand('edit.duplicate', () => {
  const { ids } = doc().selection
  if (ids.length) doc().execute(duplicateNodes(getScene(), ids))
})

const PRIMITIVES: PrimitiveKind[] = ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane']
for (const kind of PRIMITIVES) {
  const add = () => doc().execute(addPrimitive(kind, i18n.t(`tools.${kind}`)))
  registerCommand(`add.mesh.${kind}`, add) // menu Añadir
  registerCommand(`modeling.${kind}`, add) // side bar of Modeling
}
