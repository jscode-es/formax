import { toast } from '@/lib/notify/toast'
import { importContent } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import type { Scene } from '@/core/project/types'
import { coreEvents } from '@/core/events/emitter'
import i18n from '@/i18n'
import { IMPORT_EXTENSIONS, importModel } from '@/io/importers/import-model'
import { ExportError, exportModel } from '@/io/exporters/export-model'
import { EXPORT_PROFILES, type ExportFormat, type ExportProfileId } from '@/io/profiles/export-profiles'
import { addSceneToLibrary } from '@/lib/library/library-service'
import { useTimelineStore } from '@/stores/timeline-store'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { flushPendingEdits } from '@/lib/document/pending-edits'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const fileName = (p: string) => p.replace(/^.*[\\/]/, '')

/** File › Import…: pick one or more models and add them to the scene. */
export async function importModels(): Promise<void> {
  const api = window.formax
  if (!api) {
    toast.error(t('project.desktopOnly'))
    return
  }
  const files = await api.fs.showOpenDialog({
    title: t('menu.import'),
    multiple: true,
    filters: [{ name: t('io.models'), extensions: [...IMPORT_EXTENSIONS] }],
  })
  for (const file of files) {
    const name = fileName(file)
    const id = toast.loading(t('io.importing', { name }))
    try {
      const content = await importModel(await api.fs.readFile(file), name)
      const command = importContent(content, name)
      useDocumentStore.getState().execute(command)
      coreEvents.emit('viewport:frame', { nodeIds: content.rootIds })
      // Every imported model is also kept in the library.
      void addSceneToLibrary(command.apply(createProject().scene), name.replace(/\.[^.]+$/, ''), 'imported', {
        format: name.split('.').pop()?.toLowerCase() ?? 'formax',
      }).catch((err) => console.error('[library] auto-add failed', err))
      toast.success(t('io.imported', { name }), { id })
    } catch (err) {
      console.error(err)
      toast.error(t('io.importError', { name }), { id })
    }
  }
}

/** Export settings from the Export workspace options (profile defaults fill the gaps). */
function exportSettings() {
  const v = useOptionsStore.getState().values
  const profile = EXPORT_PROFILES[(v['export.exportProfile'] as ExportProfileId | undefined) ?? 'unity']
  return {
    format: (v['export.exportFormat'] as ExportFormat | undefined) ?? profile.format,
    upAxis: (v['export.upAxis'] as 'y' | 'z' | undefined) ?? profile.upAxis,
    scale: (v['export.exportScale'] as number | undefined) ?? profile.scale,
  }
}

// Picking a profile fills format / axis / scale with its defaults (still editable afterwards).
useOptionsStore.subscribe((s, prev) => {
  const profile = s.values['export.exportProfile']
  if (profile === prev.values['export.exportProfile'] || typeof profile !== 'string') return
  const p = EXPORT_PROFILES[profile as ExportProfileId]
  if (!p) return
  const { setValue } = useOptionsStore.getState()
  setValue('export.exportFormat', p.format)
  setValue('export.upAxis', p.upAxis)
  setValue('export.exportScale', p.scale)
})

/** File › Export… / Export workspace button: exports the selection, or the whole scene. */
export async function exportModels(source?: { name: string; scene: Scene }): Promise<void> {
  const api = window.formax
  if (!api) {
    toast.error(t('project.desktopOnly'))
    return
  }
  flushPendingEdits()
  const { history, selection: docSelection } = useDocumentStore.getState()
  const selection = source ? { ids: [] as string[] } : docSelection
  const settings = exportSettings()
  const base = source?.name ?? (history.present.name || t('project.untitled'))
  const file = await api.fs.showSaveDialog({
    title: t('menu.export'),
    defaultPath: `${base}.${settings.format}`,
    filters: [{ name: settings.format.toUpperCase(), extensions: [settings.format] }],
  })
  if (!file) return
  const id = toast.loading(t('io.exporting', { name: fileName(file) }))
  try {
    const { fps, start } = useTimelineStore.getState()
    const bytes = await exportModel(source?.scene ?? history.present.scene, { ...settings, nodeIds: selection.ids, animation: { fps, start } })
    await api.fs.writeFile(file, bytes)
    toast.success(t(selection.ids.length ? 'io.exportedSelection' : 'io.exported', { name: fileName(file) }), { id })
  } catch (err) {
    console.error(err)
    toast.error(err instanceof ExportError ? t('io.formatNotSupported', { format: settings.format.toUpperCase() }) : t('io.exportError'), { id })
  }
}
