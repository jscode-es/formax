/**
 * AI › Compare settings (B19.0.3): generates the reference image with each chosen configuration,
 * one after another, in a row in the scene. Each model (textured if asked) is exported as a GLB to a
 * folder the user picks, with the image and a runs.json (settings, times, peak VRAM, triangles).
 */
import { BENCH_CONFIGS, benchFolderName, benchReport, planBench, runFileName, runLetter, runSummary, seconds, type BenchConfig, type BenchPainter, type BenchRun } from '@/core/ai/bench'
import { descendants } from '@/core/project/scene-ops'
import { rowGap } from '@/core/ai/style'
import { getProvider } from '@/ai/providers/registry'
import i18n from '@/i18n'
import { exportModel } from '@/io/exporters/export-model'
import { log } from '@/lib/logging/logger'
import { notifyDesktop } from '@/lib/notify/desktop'
import { toast } from '@/lib/notify/toast'
import { useAiStore, type ReferenceImage } from '@/stores/ai-store'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { useLibraryStore } from '@/stores/library-store'
import { useOptionsStore } from '@/stores/options-store'
import { coreEvents } from '@/core/events/emitter'
import { MODEL_NAMES } from '@shared/ai/model-names'
import type { AiGenerateParams } from '@shared/types/ai'
import type { ManagedModelEntry } from '@shared/types/ai-models'
import { exclusiveAiTask } from './busy'
import { PROVIDER_MODEL, generateBenchPiece } from './generate'
import { prepareForModel } from './image-prep'
import { textureNode } from './texture'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`ai.${key}`] as T | undefined) ?? fallback

/** The image a comparison uses: the one-view image, else the front view (or any view) of Multiview. */
export function benchReference(): ReferenceImage | null {
  const ai = useAiStore.getState()
  if (ai.tab === 'single' && ai.single) return ai.single
  return ai.views.front ?? Object.values(ai.views).find((v): v is ReferenceImage => !!v) ?? ai.single ?? ai.images[0] ?? null
}

/** Whether the model a configuration needs is installed (the dialog greys out the others). */
export function configInstalled(config: BenchConfig, models: readonly ManagedModelEntry[]): boolean {
  return models.find((m) => m.info.id === PROVIDER_MODEL[config.provider])?.status.state === 'installed'
}

export const configModelName = (config: BenchConfig) => MODEL_NAMES[PROVIDER_MODEL[config.provider]].alias

/** Settings a run really sends: the AI options, with the configuration's own values on top. */
function runParams(config: BenchConfig): Partial<AiGenerateParams> & Record<string, number | boolean> {
  const p = config.params
  return {
    steps: p.steps ?? (config.provider === 'trellis2' ? opt('trellis2Steps', 12) : opt('steps', 30)),
    guidance: p.guidance ?? opt('guidance', 5),
    octreeResolution: p.octreeResolution ?? Number(opt('octree', '384')),
    texture: false,
    ...(config.provider === 'hunyuan3d' ? { fast: p.fast ?? opt('fastShape', true) } : {}),
    ...(config.provider === 'trellis2' ? { resolution: p.resolution ?? 1024 } : {}),
  }
}

function triangles(rootIds: readonly string[]): number {
  const scene = getScene()
  let total = 0
  for (const id of rootIds.flatMap((r) => [r, ...descendants(scene, r)])) {
    const n = scene.nodes[id]
    if (n?.kind === 'mesh') total += (scene.meshes[n.meshId]?.indices.length ?? 0) / 3
  }
  return total
}

async function hardwareSummary(): Promise<BenchReportHardware> {
  try {
    const hw = await window.formax!.app.getHardware()
    const gpu = hw.gpus[0] ?? null
    return { gpu: gpu?.name ?? null, vramMb: gpu?.vramMb ?? null, ramMb: hw.ramMb, os: `${hw.os.platform} ${hw.os.release}` }
  } catch {
    return { gpu: null, vramMb: null, ramMb: null, os: null }
  }
}
type BenchReportHardware = Parameters<typeof benchReport>[0]['hardware']

const extOf = (mime: string) => (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg')
const joinPath = (dir: string, file: string) => `${dir.replace(/[\\/]+$/, '')}${dir.includes('\\') ? '\\' : '/'}${file}`

/** Runs a comparison with the given configuration ids. Asks for the output folder first. */
export function runComparison(ids: readonly string[], painter: BenchPainter): Promise<void> {
  return exclusiveAiTask('generate', () => compare(ids, painter))
}

async function compare(ids: readonly string[], painter: BenchPainter): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const configs = planBench(ids)
  if (!configs.length) return void toast.info(t('aiBench.pickOne'))
  const image = benchReference()
  if (!image) return void toast.info(t('aiBench.needImage'))

  const [parent] = await api.fs.showOpenDialog({ title: t('aiBench.pickFolder'), directory: true })
  if (!parent) return
  const started = new Date()
  const dir = joinPath(parent, benchFolderName(started))
  const imageFile = `reference.${extOf(image.mime)}`
  await api.fs.writeFile(joinPath(dir, imageFile), image.data)

  const prepared = await prepareForModel(image)
  const models = await api.ai.models.list()
  const seed = opt('seed', 42)
  const library = useLibraryStore.getState()
  const collectionId = library.createCollection({ name: t('aiBench.collection', { time: started.toLocaleTimeString() }) }, library.view === 'project' ? library.currentId : null, 'project')

  const runs: BenchRun[] = []
  const placed: string[] = []
  let cursor: number | null = null
  let lastWidth = 0
  const hardware = await hardwareSummary()
  const write = async () => {
    const report = benchReport({ createdAt: started.toISOString(), app: (await api.app.getInfo().catch(() => null))?.version ?? '', image: imageFile, seed, hardware, runs })
    await api.fs.writeFile(joinPath(dir, 'runs.json'), new TextEncoder().encode(`${JSON.stringify(report, null, 2)}\n`))
  }

  try {
    for (const [index, config] of configs.entries()) {
      useAiStore.getState().setBatch({ index: index + 1, total: configs.length })
      const settings = runParams(config)
      const base: BenchRun = { letter: runLetter(index), configId: config.id, model: configModelName(config), painter: painter === 'none' ? null : MODEL_NAMES[painter].alias, settings: { ...settings, seed }, status: 'ok' }
      if (!configInstalled(config, models)) {
        runs.push({ ...base, status: 'skipped', reason: t('aiBench.notInstalled', { name: base.model }) })
        continue
      }
      const shapeStart = performance.now()
      const result = await generateBenchPiece(getProvider(config.provider), {
        images: [{ view: 'front', ...prepared }],
        seed,
        params: settings,
        name: `${base.letter} · ${t(`aiBench.configs.${config.id}`)}`,
        minX: cursor === null ? null : cursor + rowGap(lastWidth, lastWidth),
        collectionId,
      })
      if (!result) {
        runs.push({ ...base, status: 'cancelled' })
        break // cancelled or failed: stop here, keep what is done
      }
      const run: BenchRun = { ...base, shapeSeconds: seconds(performance.now() - shapeStart) }
      if (result.stats) {
        run.engineSeconds = Math.round(result.stats.seconds * 10) / 10
        if (result.stats.peakVramGb !== null) run.peakVramGb = result.stats.peakVramGb
      }
      placed.push(...result.rootIds)
      if (result.bounds) {
        cursor = result.bounds.max[0]
        lastWidth = result.bounds.max[0] - result.bounds.min[0]
      }
      if (painter !== 'none' && result.rootIds[0]) {
        const textureStart = performance.now()
        const outcome = await textureNode({ nodeId: result.rootIds[0], interactive: false, painter })
        if ('ok' in outcome) run.textureSeconds = seconds(performance.now() - textureStart)
        else run.reason = 'refused' in outcome ? t(outcome.refused.key, outcome.refused.params) : t('aiBench.textureCancelled')
      }
      run.triangles = triangles(result.rootIds)
      try {
        const file = runFileName(index, config, painter)
        await api.fs.writeFile(joinPath(dir, file), await exportModel(getScene(), { format: 'glb', upAxis: 'y', scale: 1, nodeIds: result.rootIds }))
        run.file = file
      } catch (err) {
        run.status = 'failed'
        run.reason = (err as Error).message.slice(0, 300)
      }
      runs.push(run)
      log('info', 'ai', `Compare settings: ${runSummary(run)}`)
      await write() // keep what is done even if the app closes during the next run
    }
  } finally {
    useAiStore.getState().setBatch(null)
    await write().catch((err) => console.error('[bench] could not write runs.json', err))
  }

  if (placed.length) {
    useDocumentStore.getState().selectMany(placed)
    coreEvents.emit('viewport:frame', { nodeIds: placed })
  }
  const done = runs.filter((r) => r.status === 'ok').length
  toast.success(t('aiBench.done', { done, total: configs.length, folder: dir }))
  notifyDesktop(t('aiBench.done', { done, total: configs.length, folder: dir }))
}

/** For the dialog: every configuration, in order. */
export const benchConfigs = (): readonly BenchConfig[] => BENCH_CONFIGS
