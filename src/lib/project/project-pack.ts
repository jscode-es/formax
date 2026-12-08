/**
 * Project packs (`.formaxpack`, ADR 0037): the project and its own library in one file, to take it
 * to another computer. A STORE ZIP:
 *   pack.json                     { format: 'formaxpack', version: 1 }
 *   project.formax                the project
 *   library/index.json            its library (models and folders)
 *   library/assets/<id>.formax    one file per model
 * Opening a pack imports a copy: a new project id (never clobbers a library already on this
 * computer), no file yet, so saving it asks where.
 */
import { toast } from '@/lib/notify/toast'
import { newId } from '@/core/project/factory'
import { parseProject, serializeProject } from '@/core/project/serialization'
import i18n from '@/i18n'
import { createZip, readZip, type ZipEntry } from '@/io/zip/store-zip'
import { readAssetBytes, saveIndex, writeAssetBytes, type LibraryIndex } from '@/library/storage'
import { flushPendingEdits } from '@/lib/document/pending-edits'
import { replacingProject } from '@/lib/library/project-library'
import { useDocumentStore } from '@/stores/document-store'
import { flushLibrarySaves, projectLibraryIndex, useLibraryStore } from '@/stores/library-store'
import { useTimelineStore } from '@/stores/timeline-store'

export const PACK_EXTENSION = 'formaxpack'
const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v))

/** Pure: the pack's entries for a project file and its library. */
export function buildPack(project: Uint8Array, index: LibraryIndex, assets: Record<string, Uint8Array>): Uint8Array {
  const entries: ZipEntry[] = [
    { name: 'pack.json', data: enc({ format: 'formaxpack', version: 1 }) },
    { name: 'project.formax', data: project },
    { name: 'library/index.json', data: enc({ ...index, assets: index.assets.filter((a) => assets[a.id]) }) },
    ...Object.entries(assets).map(([id, data]) => ({ name: `library/assets/${id}.formax`, data })),
  ]
  return createZip(entries)
}

/** Pure: reads a pack back. */
export function readPack(bytes: Uint8Array): { project: Uint8Array; index: LibraryIndex; assets: Record<string, Uint8Array> } {
  const entries = new Map(readZip(bytes).map((e) => [e.name, e.data]))
  const manifest = entries.get('pack.json')
  const project = entries.get('project.formax')
  if (!manifest || !project || (JSON.parse(new TextDecoder().decode(manifest)) as { format?: string }).format !== 'formaxpack') throw new Error('Not a ForMax project pack')
  const rawIndex = entries.get('library/index.json')
  const index: LibraryIndex = rawIndex ? (JSON.parse(new TextDecoder().decode(rawIndex)) as LibraryIndex) : { version: 1, assets: [], collections: [] }
  const assets: Record<string, Uint8Array> = {}
  for (const [name, data] of entries) {
    const m = /^library\/assets\/([A-Za-z0-9_-]+)\.formax$/.exec(name)
    if (m) assets[m[1]!] = data
  }
  return { project, index, assets }
}

/** File › Export project with library… */
export async function exportProjectWithLibrary(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const doc = useDocumentStore.getState()
  const name = doc.history.present.name || t('project.untitled')
  const file = await api.fs.showSaveDialog({ title: t('menu.exportPack'), defaultPath: `${name}.${PACK_EXTENSION}`, filters: [{ name: t('project.packFilter'), extensions: [PACK_EXTENSION] }] })
  if (!file) return
  try {
    flushPendingEdits()
    await flushLibrarySaves()
    const { fps, start, end } = useTimelineStore.getState()
    const project = { ...useDocumentStore.getState().history.present, name, timeline: { fps, start, end } }
    const index = projectLibraryIndex()
    const projectId = useLibraryStore.getState().projectId ?? project.id
    const assets: Record<string, Uint8Array> = {}
    for (const a of index.assets) {
      try {
        assets[a.id] = await readAssetBytes({ scope: 'project', projectId }, a.id)
      } catch (err) {
        console.error('[pack] missing asset file', a.id, err)
      }
    }
    await api.fs.writeFile(file, buildPack(serializeProject(project), index, assets))
    toast.success(t('project.packExported', { name, count: Object.keys(assets).length }))
  } catch (err) {
    console.error(err)
    toast.error(t('project.packExportError'))
  }
}

/** Opens a pack as a new, unsaved project with its library. Returns false if it could not be read. */
export async function openPack(bytes: Uint8Array, name: string): Promise<boolean> {
  const pack = readPack(bytes)
  const project = parseProject(pack.project)
  const id = newId('prj')
  const where = { scope: 'project' as const, projectId: id }
  for (const [assetId, data] of Object.entries(pack.assets)) await writeAssetBytes(where, assetId, data)
  await saveIndex(where, { ...pack.index, assets: pack.index.assets.filter((a) => pack.assets[a.id]), defaultsSeeded: true })
  await replacingProject(() => useDocumentStore.getState().load({ ...project, id, name }, null))
  // Not on disk as a .formax yet: mark it unsaved, so closing it asks to save (else its library would go).
  useDocumentStore.setState((s) => ({ saved: { ...s.saved } }))
  return true
}
