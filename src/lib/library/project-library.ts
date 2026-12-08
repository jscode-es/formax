/**
 * Each project has its own library (ADR 0037): whenever the document's project changes (new,
 * open, "save as"), the library panel switches to that project's library.
 */
import { useDocumentStore } from '@/stores/document-store'
import { useLibraryStore } from '@/stores/library-store'
import { readProjectId } from '@/core/project/serialization'
import { deleteProjectData, hasProjectMarker, listProjectIds, writeProjectMarker } from '@/library/storage'

let started = false

/** Opens the document's project library if it is not the one loaded. */
export async function ensureProjectLibrary(): Promise<void> {
  const id = useDocumentStore.getState().history.present.id
  if (id !== useLibraryStore.getState().projectId) await useLibraryStore.getState().openProject(id)
}

/**
 * Follows the document's project. Safe to call again (e.g. after the library store was reloaded
 * in development): it always syncs, and subscribes only once.
 */
export function startProjectLibrary(): void {
  void ensureProjectLibrary()
  if (started) return
  started = true
  useDocumentStore.subscribe((s, prev) => {
    if (s.history.present.id !== prev.history.present.id) void ensureProjectLibrary()
  })
}

/** Runs `replace` (a new or opened document) and, if the project it replaced was never saved, deletes its library. */
export async function replacingProject(replace: () => void | Promise<unknown>): Promise<void> {
  const before = useDocumentStore.getState()
  const oldId = before.history.present.id
  const neverSaved = before.filePath === null
  await replace()
  if (neverSaved && useDocumentStore.getState().history.present.id !== oldId) await useLibraryStore.getState().forgetProject(oldId)
}

/**
 * Start-up: deletes the data folders of projects that were never saved (left behind when the app
 * was closed abruptly). A folder is kept when it has the marker of a saved project or belongs to
 * a recent file (folders made before markers existed get one then).
 */
export async function cleanOrphanProjects(): Promise<void> {
  const api = window.formax
  if (!api) return
  const current = useDocumentStore.getState().history.present.id
  const unmarked: string[] = []
  for (const id of await listProjectIds()) if (id !== current && !(await hasProjectMarker(id))) unmarked.push(id)
  if (!unmarked.length) return
  const recent = new Map<string, string>()
  for (const r of await api.recent.list().catch(() => [])) {
    const bytes = await api.fs.readFileIfExists(r.path).catch(() => null)
    const id = bytes && readProjectId(bytes)
    if (id) recent.set(id, r.path)
  }
  for (const id of unmarked) {
    const file = recent.get(id)
    if (file) await writeProjectMarker(id, file).catch(() => undefined)
    else await deleteProjectData(id).catch((err) => console.error('[library] orphan cleanup failed', id, err))
  }
}
