import { toast } from '@/lib/notify/toast'
import { FORMAX_EXTENSION, parseProject, serializeProject } from '@/core/project/serialization'
import i18n from '@/i18n'
import { useDialogStore } from '@/stores/dialog-store'
import { sceneStats } from '@/core/project/scene-ops'
import { useTimelineStore } from '@/stores/timeline-store'
import { selectDirty, useDocumentStore } from '@/stores/document-store'
import { recordVersion } from './versions'
import { flushPendingEdits } from '@/lib/document/pending-edits'

/**
 * Project file workflow (new / open / save / save as / recent) on top of the
 * Electron fs bridge. In a plain browser these show a "desktop only" message.
 */
const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const FILTERS = [{ name: 'ForMax', extensions: [FORMAX_EXTENSION] }]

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
  if (await confirmDiscard()) useDocumentStore.getState().newProject()
}

export async function openProject(path?: string): Promise<boolean> {
  const api = bridge()
  if (!api) return false
  if (!(await confirmDiscard())) return false
  const file = path ?? (await api.fs.showOpenDialog({ title: t('menu.openProject'), filters: FILTERS }))[0]
  if (!file) return false
  try {
    const project = parseProject(await api.fs.readFile(file))
    useDocumentStore.getState().load({ ...project, name: baseName(file) }, file)
    await api.recent.add(file)
    toast.success(t('project.opened', { name: baseName(file) }))
    return true
  } catch (err) {
    console.error(err)
    toast.error(t('project.openError', { name: baseName(file) }))
    return false
  }
}

async function writeTo(file: string): Promise<boolean> {
  const api = bridge()
  if (!api) return false
  try {
    const name = baseName(file)
    flushPendingEdits()
    const { fps, start, end } = useTimelineStore.getState()
    const project = { ...useDocumentStore.getState().history.present, name, timeline: { fps, start, end } }
    await api.fs.writeFile(file, serializeProject(project))
    useDocumentStore.getState().markSaved(file, name)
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
  return file ? writeTo(file) : false
}

export async function saveProject(): Promise<boolean> {
  const { filePath } = useDocumentStore.getState()
  return filePath ? writeTo(filePath) : saveProjectAs()
}

/** Window close requested by the OS / title bar. */
export async function handleCloseRequest(): Promise<void> {
  if (await confirmDiscard()) window.formax?.window.confirmClose()
}
