import { toast } from '@/lib/notify/toast'
import { FORMAX_EXTENSION, parseProject, serializeProject } from '@/core/project/serialization'
import i18n from '@/i18n'
import { useDialogStore } from '@/stores/dialog-store'
import { sceneStats } from '@/core/project/scene-ops'
import { useTimelineStore } from '@/stores/timeline-store'
import { selectDirty, useDocumentStore } from '@/stores/document-store'
import { recordVersion } from './versions'
import { flushPendingEdits } from '@/lib/document/pending-edits'
import { replacingProject } from '@/lib/library/project-library'
import { newId } from '@/core/project/factory'
import { useLibraryStore } from '@/stores/library-store'
import { writeProjectMarker } from '@/library/storage'
import { openPack, PACK_EXTENSION } from './project-pack'

/**
 * Project file workflow (new / open / save / save as / recent) on top of the
 * Electron fs bridge. In a plain browser these show a "desktop only" message.
 */
const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const FILTERS = [{ name: 'ForMax', extensions: [FORMAX_EXTENSION] }]
// Open also accepts project packs (project + library, ADR 0037).
const OPEN_FILTERS = [{ name: 'ForMax', extensions: [FORMAX_EXTENSION, PACK_EXTENSION] }]

function bridge() {
  const api = window.formax
  if (!api) toast.error(t('project.desktopOnly'))
  return api
}

const baseName = (p: string) => p.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
const projectTitle = () => useDocumentStore.getState().history.present.name || t('project.untitled')

/** Resolves unsaved changes before a destructive action. Returns false if the user cancelled. */
export async function confirmDiscard(): Promise<boolean> {
  if (!selectDirty(useDocumentStore.getState())) return true
  const choice = await useDialogStore.getState().askUnsaved(projectTitle())
  if (choice === 'cancel') return false
  if (choice === 'save') return saveProject()
  return true
}

export async function newProject(): Promise<void> {
  // A project that was never saved can't be reopened: its library goes with it (ADR 0037).
  if (await confirmDiscard()) await replacingProject(() => useDocumentStore.getState().newProject())
}

export async function openProject(path?: string): Promise<boolean> {
  const api = bridge()
  if (!api) return false
  if (!(await confirmDiscard())) return false
  const file = path ?? (await api.fs.showOpenDialog({ title: t('menu.openProject'), filters: OPEN_FILTERS }))[0]
  if (!file) return false
  try {
    if (file.toLowerCase().endsWith(`.${PACK_EXTENSION}`)) {
      await openPack(await api.fs.readFile(file), baseName(file))
      await api.recent.add(file)
      toast.success(t('project.packOpened', { name: baseName(file) }))
      return true
    }
    const project = parseProject(await api.fs.readFile(file))
    await replacingProject(() => useDocumentStore.getState().load({ ...project, name: baseName(file) }, file))
    // Its library folder belongs to a project on disk: start-up cleanup keeps it.
    void writeProjectMarker(project.id, file).catch(() => undefined)
    await api.recent.add(file)
    toast.success(t('project.opened', { name: baseName(file) }))
    return true
  } catch (err) {
    console.error(err)
    toast.error(t('project.openError', { name: baseName(file) }))
    return false
  }
}

async function writeTo(file: string, asCopy = false): Promise<boolean> {
  const api = bridge()
  if (!api) return false
  try {
    const name = baseName(file)
    flushPendingEdits()
    if (asCopy) {
      // "Save as" over a saved project: the copy is a separate project with its own library
      // (a copy of the current one), so the two files never share it (ADR 0037).
      const id = newId('prj')
      await useLibraryStore.getState().rebindProject(id)
      useDocumentStore.getState().reassignId(id)
    }
    const { fps, start, end } = useTimelineStore.getState()
    const project = { ...useDocumentStore.getState().history.present, name, timeline: { fps, start, end } }
    await api.fs.writeFile(file, serializeProject(project))
    useDocumentStore.getState().markSaved(file, name)
    void writeProjectMarker(project.id, file).catch(() => undefined)
    await api.recent.add(file)
    void recordVersion(project, sceneStats(project.scene).triangles).catch((err) => console.error('[versions] snapshot failed', err))
    toast.success(t('project.saved', { name }))
    return true
  } catch (err) {
    console.error(err)
    toast.error(t('project.saveError'))
    return false
  }
}

export async function saveProjectAs(): Promise<boolean> {
  const api = bridge()
  if (!api) return false
  const file = await api.fs.showSaveDialog({
    title: t('menu.saveAs'),
    defaultPath: `${useDocumentStore.getState().history.present.name || t('project.untitled')}.${FORMAX_EXTENSION}`,
    filters: FILTERS,
  })
  if (!file) return false
  const current = useDocumentStore.getState().filePath
  return writeTo(file, current !== null && current !== file)
}

export async function saveProject(): Promise<boolean> {
  const { filePath } = useDocumentStore.getState()
  return filePath ? writeTo(filePath) : saveProjectAs()
}

/** Window close requested by the OS / title bar. */
export async function handleCloseRequest(): Promise<void> {
  if (!(await confirmDiscard())) return
  const { filePath, history } = useDocumentStore.getState()
  if (filePath === null) await useLibraryStore.getState().forgetProject(history.present.id)
  window.formax?.window.confirmClose()
}
