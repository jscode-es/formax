import { addPrimitive, deleteNodes, duplicateNodes } from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import type { PrimitiveKind } from '@/geometry/primitives'
import i18n from '@/i18n'
import { addSelectionToLibrary, assetScene, deleteAsset, duplicateAsset, openAsset, renameAsset } from '@/lib/library/library-service'
import { mergeSelectedByDistance, runMeshTask } from '@/lib/jobs/mesh-jobs'
import { exportModels, importModels } from '@/lib/project/import-export'
import { newProject, openProject, saveProject, saveProjectAs } from '@/lib/project/project-files'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { useDialogStore } from '@/stores/dialog-store'
import { useJobsStore } from '@/stores/jobs-store'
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

type ArgHandler = (arg: string) => void
const argHandlers = new Map<string, ArgHandler>()

/** Commands that take one argument, invoked as "prefix:arg" (e.g. "library.open:<assetId>"). */
export function registerArgCommand(prefix: string, handler: ArgHandler): void {
  argHandlers.set(prefix, handler)
}

export function executeCommand(id: string): void {
  const handler = handlers.get(id)
  if (handler) return handler()
  const sep = id.indexOf(':')
  if (sep > 0) {
    const argHandler = argHandlers.get(id.slice(0, sep))
    if (argHandler) return argHandler(id.slice(sep + 1))
  }
  console.info(`[commands] "${id}" not implemented yet`)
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
registerCommand('project.new', () => void newProject())
registerCommand('project.open', () => void openProject())
registerCommand('project.save', () => void saveProject())
registerCommand('project.saveAs', () => void saveProjectAs())
registerCommand('project.versions', () => useDialogStore.getState().setVersionsOpen(true))
registerCommand('io.import', () => void importModels())
registerCommand('io.export', () => void exportModels())
registerCommand('export.run', () => void exportModels())

// ── Library ────────────────────────────────────────────────────────────────
registerCommand('jobs.open', () => useJobsStore.getState().setPanelOpen(true))
registerCommand('modeling.smoothNormals', () => void runMeshTask('mesh.smoothNormals', 'jobs.tasks.smoothNormals'))
registerCommand('modeling.flatNormals', () => void runMeshTask('mesh.flatNormals', 'jobs.tasks.flatNormals'))
registerCommand('modeling.mergeByDistance', () => void mergeSelectedByDistance())
registerCommand('library.addSelection', () => void addSelectionToLibrary())
registerArgCommand('library.open', (id) => void openAsset(id))
registerArgCommand('library.duplicate', (id) => void duplicateAsset(id))
registerArgCommand('library.rename', (id) => void renameAsset(id))
registerArgCommand('library.delete', (id) => void deleteAsset(id))
registerArgCommand('library.export', (id) => void assetScene(id).then((src) => src && exportModels(src)))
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
