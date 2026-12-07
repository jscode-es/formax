import { toast } from '@/lib/notify/toast'
import { importContent } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import type { Scene } from '@/core/project/types'
import { coreEvents } from '@/core/events/emitter'
import i18n from '@/i18n'
import { IMPORT_EXTENSIONS, importModel } from '@/io/importers/import-model'
import { ExportError, exportModel } from '@/io/exporters/export-model'
import { EXPORT_PROFILES, SUPPORTED_EXPORT_FORMATS, type ExportFormat, type ExportProfileId, exportExtension } from '@/io/profiles/export-profiles'
import { addSceneToLibrary } from '@/lib/library/library-service'
import { useTimelineStore } from '@/stores/timeline-store'
import { setTransforms } from '@/core/commands/scene-commands'
import { meshTargets } from '@/core/project/scene-ops'
import { worldMatrix } from '@/core/project/world'
import { transformPositions } from '@/geometry/mesh/transform'
import { useDocumentStore } from '@/stores/document-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useOptionsStore } from '@/stores/options-store'
import { flushPendingEdits } from '@/lib/document/pending-edits'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const fileName = (p: string) => p.replace(/^.*[\\/]/, '')

/** File › Import…: pick one or more models and add them to the scene. */
/** Size (largest extent, metres) of the given nodes' meshes in the current document. */
function extentOf(ids: readonly string[]): number {
  const scene = useDocumentStore.getState().history.present.scene
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (const id of meshTargets(scene, ids)) {
    const node = scene.nodes[id]
    const mesh = node?.kind === 'mesh' ? scene.meshes[node.meshId] : undefined
    if (!mesh) continue
    const p = transformPositions(mesh.positions, worldMatrix(scene, id))
    for (let i = 0; i < p.length; i += 3) for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a]!, p[i + a]!)
      max[a] = Math.max(max[a]!, p[i + a]!)
    }
  }
  return isFinite(min[0]!) ? Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) : 0
}

/**
 * Files often declare the wrong unit (an FBX saying decimetres for a model made in centimetres).
 * When the model comes out implausibly big or small, offer a one-click power-of-ten rescale.
 */
function suggestScale(rootIds: readonly string[], name: string): void {
  const size = extentOf(rootIds)
  if (!(size > 10 || (size > 0 && size < 0.05))) return
  const factor = Math.pow(10, -Math.round(Math.log10(size / 1.5)))
  const fmt = new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 3 })
  toast.info(t('io.oddSize', { name, size: fmt.format(size), after: fmt.format(size * factor) }), {
    duration: 15000,
    action: {
      label: t('io.rescale', { factor: fmt.format(factor) }),
      onClick: () => {
        const scene = useDocumentStore.getState().history.present.scene
        const items = rootIds.flatMap((id) => {
          const n = scene.nodes[id]
          if (!n) return []
          const s = (v: readonly number[]) => v.map((x) => x * factor) as [number, number, number]
          return [{ id, transform: { position: s(n.transform.position), scale: s(n.transform.scale) } }]
        })
        useDocumentStore.getState().execute({ ...setTransforms(items), labelKey: 'history.rescale' })
        coreEvents.emit('viewport:frame', { nodeIds: [...rootIds] })
      },
    },
  })
}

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
  if (files.length) useWorkspaceStore.getState().revealViewport()
  for (const file of files) {
    const name = fileName(file)
    const id = toast.loading(t('io.importing', { name }))
    try {
      const timeline = useTimelineStore.getState()
      const content = await importModel(await api.fs.readFile(file), name, { fps: timeline.fps, start: timeline.start })
      const command = importContent(content, name)
      useDocumentStore.getState().execute(command)
      // The file's animations fit in the timeline.
      if (content.animation && content.animation.lastFrame > timeline.end) timeline.setRange(timeline.start, content.animation.lastFrame)
      coreEvents.emit('viewport:frame', { nodeIds: content.rootIds })
      // Every imported model is also kept in the library.
      void addSceneToLibrary(command.apply(createProject().scene), name.replace(/\.[^.]+$/, ''), 'imported', {
        format: name.split('.').pop()?.toLowerCase() ?? 'formax',
      }).catch((err) => console.error('[library] auto-add failed', err))
      toast.success(t('io.imported', { name }), { id })
      suggestScale(content.rootIds, name)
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
  // Say so before the save dialog rather than after choosing a file.
  if (!SUPPORTED_EXPORT_FORMATS.includes(settings.format)) return void toast.error(t('io.formatNotSupported', { format: settings.format.toUpperCase() }))
  const base = source?.name ?? (history.present.name || t('project.untitled'))
  const file = await api.fs.showSaveDialog({
    title: t('menu.export'),
    defaultPath: `${base}.${exportExtension(settings.format)}`,
    filters: [{ name: settings.format.toUpperCase(), extensions: [exportExtension(settings.format)] }],
  })
  if (!file) return
  const id = toast.loading(t('io.exporting', { name: fileName(file) }))
  try {
    const { fps, start } = useTimelineStore.getState()
    let bytes = await exportModel(source?.scene ?? history.present.scene, { ...settings, nodeIds: selection.ids, animation: { fps, start } })
    // Export › Draco: geometry compressed in the main process (GLB only).
    if (settings.format === 'glb' && useOptionsStore.getState().values['export.compressDraco'] === true) bytes = await api.exporter.compressDraco(bytes)
    await api.fs.writeFile(file, bytes)
    toast.success(t(selection.ids.length ? 'io.exportedSelection' : 'io.exported', { name: fileName(file) }), { id })
  } catch (err) {
    console.error(err)
    toast.error(err instanceof ExportError ? t('io.formatNotSupported', { format: settings.format.toUpperCase() }) : t('io.exportError'), { id })
  }
}
