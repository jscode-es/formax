import { cloudAiEnabled } from './cloud-switch'
import { log } from '@/lib/logging/logger'
import { notifyDesktop } from '@/lib/notify/desktop'
import { separateObject } from '@/lib/modeling/separate'
import { toast } from '@/lib/notify/toast'
import { clayUntextured, contentBounds, deleteNodes, importContent, placeContent, scaleContentAxes, sceneBounds, setTransform, withAiReference, type ImportedContent } from '@/core/commands/scene-commands'
import { hasNotes, notesScale, parseNotes } from '@/core/ai/notes'
import { shapeResolution } from '@/core/ai/shape-resolution'
import { BAKE_DETAIL_FACES } from '@/core/ai/baked-detail'
import { bakeGeneratedDetail } from './baked-detail'
import { composeNegative, composePrompt, planBatch, planImageBatch, rowGap, type AiStyle, type BatchItem } from '@/core/ai/style'
import type { Vec3 } from '@/core/project/types'
import { coreEvents } from '@/core/events/emitter'
import { createProject, newId } from '@/core/project/factory'
import { getProvider } from '@/ai/providers/registry'
import i18n from '@/i18n'
import { importModel } from '@/io/importers/import-model'
import { decimateSelection, hardSurfaceSelection } from '@/lib/jobs/mesh-jobs'
import { runJob } from '@/lib/jobs/queue'
import { whileInferring } from '@/stores/viewport-store'
import { addSceneToLibrary } from '@/lib/library/library-service'
import { GenerationPreviewController } from './preview-controller'
import { exclusiveAiTask, type AiRefusal } from './busy'
import { prepareForModel } from './image-prep'
import { useAiStore, type AiInputTab, type ReferenceImage, type ReferenceView } from '@/stores/ai-store'
import type { AiProviderInfo } from '@/ai/providers/registry'
import { useDialogStore } from '@/stores/dialog-store'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { useLibraryStore } from '@/stores/library-store'
import { useOptionsStore } from '@/stores/options-store'
import type { AiGenerateParams, AiGenerateRequest, AiImageInput, LocalAiProviderId, RemoteAiProviderId } from '@shared/types/ai'
import type { ManagedModelId } from '@shared/types/ai-models'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`ai.${key}`] as T | undefined) ?? fallback

/** Selected provider (from AI options). Hunyuan3D-2 is the default: it installs automatically on Windows. */
export function currentProvider() {
  return { provider: getProvider(opt('aiShapeModel', 'hunyuan3d')) }
}

/** Input tabs the provider accepts: text and multiview only when it really supports them. */
export function supportedTabs(provider: AiProviderInfo): AiInputTab[] {
  const tabs: AiInputTab[] = []
  if (provider.capabilities.text) tabs.push('text')
  if (provider.capabilities.image) tabs.push('single', 'batch')
  if (provider.capabilities.multiview) tabs.push('multiview')
  return tabs
}

/** The chosen tab, or the closest one the provider accepts (multiview → single view). */
export function effectiveTab(tab: AiInputTab, provider: AiProviderInfo): AiInputTab {
  const tabs = supportedTabs(provider)
  if (tabs.includes(tab)) return tab
  return tabs.includes('single') ? 'single' : (tabs[0] ?? tab)
}

/** Managed model that runs each local provider. */
export const PROVIDER_MODEL: Record<LocalAiProviderId, ManagedModelId> = { hunyuan3d: 'hunyuan3d-2mini', hunyuan3d21: 'hunyuan3d-21', trellis: 'trellis-image-large', trellis2: 'trellis2-image', triposg: 'triposg' }

/** Picks an image file for a reference slot. */
export async function pickReference(): Promise<ReferenceImage | null> {
  return (await pickReferences(false))[0] ?? null
}

/** Picks one or several image files (image batch). */
export async function pickReferences(multiple = true): Promise<ReferenceImage[]> {
  const api = window.formax
  if (!api) {
    toast.error(t('project.desktopOnly'))
    return []
  }
  const files = await api.fs.showOpenDialog({ title: t(multiple ? 'ai.pickImages' : 'ai.pickImage'), multiple, filters: [{ name: t('ai.images'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
  const out: ReferenceImage[] = []
  for (const file of files) {
    const data = await api.fs.readFile(file)
    const ext = file.split('.').pop()?.toLowerCase()
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
    out.push({ name: file.replace(/^.*[\\/]/, ''), mime, data, previewUrl: URL.createObjectURL(new Blob([data.slice()], { type: mime })) })
  }
  return out
}

/**
 * Whether the provider can generate now: a local model installed, or a cloud service with its API
 * key saved (ADR 0023). Null = ready; else why not (i18n key and params).
 */
export async function providerRefusal(provider: AiProviderInfo): Promise<AiRefusal | null> {
  const api = window.formax
  if (!api) return { key: 'project.desktopOnly' }
  if (!provider.available) return { key: 'ai.providerPending', params: { name: provider.name } }
  if (provider.kind === 'remote') {
    if (!cloudAiEnabled()) return { key: 'ai.cloud.disabled', params: { name: provider.name } }
    const keys = await api.ai.keys.status()
    return keys.configured.includes(provider.id as RemoteAiProviderId) ? null : { key: 'ai.cloud.noKey', params: { name: provider.name } }
  }
  const models = await api.ai.models.list()
  const state = models.find((m) => m.info.id === PROVIDER_MODEL[provider.id as LocalAiProviderId])?.status.state
  return state === 'installed' ? null : { key: state === 'outdated' ? 'aiModels.needsUpdate' : 'aiModels.installFirst', params: { name: provider.name } }
}

/** Opens what fixes a refusal: the models dialog (install a model or save a cloud API key). */
function openFix(refusal: AiRefusal): void {
  if (refusal.key === 'ai.cloud.noKey' || refusal.key === 'ai.cloud.disabled' || refusal.key.startsWith('aiModels.')) useDialogStore.getState().setModelsOpen(true)
}

/** Readable reason of a failed cloud generation (the main process sends a short code or the service's message). */
export function cloudFailure(err: unknown): string {
  const raw = (err as Error)?.message ?? String(err)
  const code = raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/^RemoteAiError: /, '').trim()
  const known = ['no-key', 'auth', 'credits', 'rate-limit', 'timeout']
  return known.includes(code) ? t(`ai.cloud.errors.${code}`) : code.startsWith('network') ? t('ai.cloud.errors.network') : code.slice(0, 200)
}

/** Refreshes installed-model status; the status bar shows whether the selected model is ready. */
export async function checkAiHealth(): Promise<void> {
  const { provider } = currentProvider()
  useAiStore.setState({ mode: provider.kind, model: provider.name })
  if (!provider.available || !window.formax) {
    useAiStore.setState({ health: 'unknown', healthMessage: null })
    return
  }
  useAiStore.setState({ health: 'checking' })
  if (provider.kind === 'remote') {
    const refusal = await providerRefusal(provider)
    useAiStore.setState({ health: refusal ? 'error' : 'ok', healthMessage: refusal ? i18n.t(refusal.key, refusal.params ?? {}) : null })
    return
  }
  const models = await window.formax.ai.models.list()
  useAiStore.setState({ models })
  const status = models.find((m) => m.info.id === PROVIDER_MODEL[provider.id as LocalAiProviderId])?.status
  useAiStore.setState({
    health: status?.state === 'installed' ? 'ok' : 'error',
    healthMessage: status?.state === 'installed' ? null : i18n.t('aiModels.notInstalled'),
  })
}

async function collectInputs(): Promise<{ mode: AiGenerateRequest['mode']; images: AiImageInput[]; prompt?: string } | null> {
  const ai = useAiStore.getState()
  const tab = effectiveTab(ai.tab, currentProvider().provider)
  const toInput = async (view: ReferenceView, img: ReferenceImage): Promise<AiImageInput> => ({ view, ...(await prepareForModel(img)) })
  if (tab === 'text') return ai.prompt.trim() ? { mode: 'text', images: [], prompt: ai.prompt.trim() } : null
  if (tab === 'single') return ai.single ? { mode: 'single', images: [await toInput('front', ai.single)] } : null
  const images = await Promise.all((Object.entries(ai.views) as [ReferenceView, ReferenceImage][]).map(([v, img]) => toInput(v, img)))
  // The front view (or the first one) goes first: it drives single-image providers.
  images.sort((a, b) => (a.view === 'front' ? -1 : b.view === 'front' ? 1 : 0))
  return images.length ? { mode: images.length > 1 ? 'multiview' : 'single', images } : null
}

/** AI › Generate model: runs the local provider as a background job and imports the GLB. */
export function generateModel(): Promise<void> {
  return exclusiveAiTask('generate', runGeneration)
}

/** Left edge for a new model: to the right of what the scene already shows, so it never lands inside it. */
function nextFreeX(): number | null {
  const b = sceneBounds(getScene(), { visibleOnly: true })
  if (!b) return null
  const width = b.max[0] - b.min[0]
  return b.max[0] + rowGap(width, width)
}

/** The project's active AI style (B6.7), if it still exists in the library. */
export function activeStyle(): AiStyle | null {
  const id = getScene().aiStyleId
  return id ? (useLibraryStore.getState().styles.find((s) => s.id === id) ?? null) : null
}

/** One piece to generate: inputs as sent to the model, plus how to place and record it. */
interface PieceSpec {
  inputs: { mode: AiGenerateRequest['mode']; images: AiImageInput[]; prompt?: string }
  /** What the piece is, without the style (names it). */
  description?: string
  negative?: string
  seed: number
  height: number | null
  /** Left side of the piece in a row (batches); null = where the model puts it. */
  minX: number | null
  collectionId?: string | null
  frame: boolean
  /** Settings that win over the AI options (AI › Compare settings). */
  params?: Partial<AiGenerateParams>
  /** Name of the model in the scene and the library (default: the description or the provider and time). */
  name?: string
  /** Run AI › Postprocess after importing (default true; a comparison keeps the raw model). */
  postprocess?: boolean
}

/** Time and peak GPU memory the engine reported for the job (local models only). */
export interface PieceStats {
  seconds: number
  peakVramGb: number | null
}

type PieceResult = { bounds: { min: Vec3; max: Vec3 } | null; rootIds: string[]; stats: PieceStats | null } | null

async function runGeneration(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const { provider } = currentProvider()
  const refusal = await providerRefusal(provider)
  if (refusal) {
    toast.info(t(refusal.key, refusal.params))
    return openFix(refusal)
  }

  const ai = useAiStore.getState()
  const style = activeStyle()
  const tab = effectiveTab(ai.tab, provider)
  if (tab === 'text' && ai.batchMode) return runBatch(provider, style)
  if (tab === 'batch') return runImageBatch(provider, style)

  const inputs = await collectInputs()
  if (!inputs) return void toast.info(t('ai.needInput'))
  if (inputs.mode === 'text' && !provider.capabilities.text) return void toast.info(t('ai.textNotSupported', { name: provider.name }))
  const description = inputs.prompt
  const negative = composeNegative(style)
  await generatePiece(provider, {
    inputs: description ? { ...inputs, prompt: composePrompt(description, style) } : inputs,
    ...(description ? { description } : {}),
    ...(inputs.mode === 'text' && negative ? { negative } : {}),
    seed: style ? style.seed : opt('seed', 42),
    height: style?.height ?? null,
    minX: nextFreeX(),
    frame: true,
  })
}

/** Text tab in batch mode: one piece per line (× variants), in a row, with the active style. */
async function runBatch(provider: AiProviderInfo, style: AiStyle | null): Promise<void> {
  if (!provider.capabilities.text) return void toast.info(t('ai.textNotSupported', { name: provider.name }))
  const ai = useAiStore.getState()
  const items = planBatch(ai.prompt, ai.variants, style, opt('seed', 42))
  if (!items.length) return void toast.info(t('ai.needInput'))
  const negative = composeNegative(style)
  await runPieces(items, style, (item) => ({ inputs: { mode: 'text', images: [], prompt: composePrompt(item.description, style) }, ...(negative ? { negative } : {}) }))
}

/** "Batch" tab: one model per image, in a row, in a library collection. */
async function runImageBatch(provider: AiProviderInfo, style: AiStyle | null): Promise<void> {
  if (!provider.capabilities.image) return void toast.info(t('ai.imageNotSupported', { name: provider.name }))
  const images = useAiStore.getState().images
  if (!images.length) return void toast.info(t('ai.needImages'))
  const items = planImageBatch(images.map((i) => i.name), style, opt('seed', 42))
  const prepared = await Promise.all(images.map((img) => prepareForModel(img)))
  await runPieces(items, style, (_item, index) => ({ inputs: { mode: 'single', images: [{ view: 'front', ...prepared[index]! }] } }))
}

/** Generates batch pieces one after another, in a row, in a new library collection when more than one. */
async function runPieces(items: BatchItem[], style: AiStyle | null, inputsOf: (item: BatchItem, index: number) => Pick<PieceSpec, 'inputs' | 'negative'>): Promise<void> {
  const { provider } = currentProvider()
  const library = useLibraryStore.getState()
  const collectionId =
    items.length > 1
      ? library.createCollection({ name: t('ai.batchCollection', { style: style?.name ?? t('ai.noStyle'), time: new Date().toLocaleTimeString() }) }, library.view === 'project' ? library.currentId : null, 'project')
      : null
  const placed: string[] = []
  let cursor: number | null = null
  let lastWidth = 0
  let done = 0
  try {
    for (const [index, item] of items.entries()) {
      useAiStore.getState().setBatch({ index: index + 1, total: items.length })
      const minX: number | null = cursor === null ? null : cursor + rowGap(lastWidth, lastWidth)
      const result = await generatePiece(provider, {
        ...inputsOf(item, index),
        description: item.description,
        seed: item.seed,
        height: item.height,
        minX,
        collectionId,
        frame: false,
      })
      if (!result) break // cancelled or failed: keep what is done
      done++
      placed.push(...result.rootIds)
      if (result.bounds) {
        cursor = result.bounds.max[0]
        lastWidth = result.bounds.max[0] - result.bounds.min[0]
      }
    }
  } finally {
    useAiStore.getState().setBatch(null)
  }
  if (placed.length) {
    useDocumentStore.getState().selectMany(placed)
    coreEvents.emit('viewport:frame', { nodeIds: placed })
  }
  if (items.length > 1) {
    toast.success(t('ai.batchDone', { done, total: items.length }))
    notifyDesktop(t('ai.batchDone', { done, total: items.length }))
  }
}

export type GenerateOutcome = { ok: true; rootIds: string[] } | { refused: AiRefusal } | { cancelled: true }

/**
 * Text → 3D for agent tools (B6.9): no dialogs, the project's style applies. With `replaceId` the
 * new model takes that object's place on the ground plane and the old one is deleted (during an
 * agent session it all stays one undo step). The caller holds the AI lock.
 */
export async function generateForAgent(opts: { prompt: string; seed?: number; replaceId?: string }): Promise<GenerateOutcome> {
  const api = window.formax
  if (!api) return { refused: { key: 'project.desktopOnly' } }
  const { provider } = currentProvider()
  if (!provider.capabilities.text) return { refused: { key: 'ai.textNotSupported', params: { name: provider.name } } }
  const refusal = await providerRefusal(provider)
  if (refusal) return { refused: refusal }
  const description = opts.prompt.trim().slice(0, 400)
  if (!description) return { refused: { key: 'ai.needInput' } }
  const old = opts.replaceId ? getScene().nodes[opts.replaceId] : undefined
  const style = activeStyle()
  const negative = composeNegative(style)
  const result = await generatePiece(provider, {
    inputs: { mode: 'text', images: [], prompt: composePrompt(description, style) },
    description,
    ...(negative ? { negative } : {}),
    seed: opts.seed ?? (style ? style.seed : opt('seed', 42)),
    height: style?.height ?? null,
    // A replacement takes the old object's place afterwards; anything else goes beside the scene.
    minX: old ? null : nextFreeX(),
    frame: false,
  })
  if (!result) return { cancelled: true }
  if (old) {
    const doc = useDocumentStore.getState()
    for (const id of result.rootIds) {
      const p = getScene().nodes[id]?.transform.position
      if (p) doc.execute(setTransform(id, { position: [p[0] + old.transform.position[0], p[1], p[2] + old.transform.position[2]] }))
    }
    if (getScene().nodes[old.id]) doc.execute(deleteNodes([old.id]))
    doc.selectMany(result.rootIds)
  }
  return { ok: true, rootIds: result.rootIds }
}

/** Scales a generated model as its notes ask (one toast says what was done or not understood). */
function applyNotes(content: ImportedContent, parsed: ReturnType<typeof parseNotes> | null, notes: string, provider: AiProviderInfo): ImportedContent {
  if (!parsed || !notes) return content
  if (!hasNotes(parsed)) {
    // Rodin read the text itself; for the rest say nothing was applied.
    if (provider.id !== 'rodin') toast.info(t('ai.notes.notUnderstood'))
    return content
  }
  const b = contentBounds(content)
  if (!b) return content
  const size = { x: b.max[0] - b.min[0], y: b.max[1] - b.min[1], z: b.max[2] - b.min[2] }
  const s = notesScale(size, parsed)
  const out = scaleContentAxes(content, [s.x, s.y, s.z])
  const nb = contentBounds(out)
  if (nb) {
    const cm = (v: number) => (Math.round(v * 1000) / 10).toLocaleString(i18n.language)
    toast.info(t('ai.notes.applied', { size: `${cm(nb.max[0] - nb.min[0])} × ${cm(nb.max[1] - nb.min[1])} × ${cm(nb.max[2] - nb.min[2])} cm` }))
  }
  log('info', 'ai', `Notes applied: scale ${s.x.toFixed(3)} × ${s.y.toFixed(3)} × ${s.z.toFixed(3)}`, notes.slice(0, 400))
  return out
}

/**
 * One run of AI › Compare settings (lib/ai/bench.ts): the reference image with the given settings,
 * placed in the row at `minX`, without postprocess. The caller holds the AI lock.
 */
export function generateBenchPiece(
  provider: AiProviderInfo,
  spec: { images: AiImageInput[]; seed: number; params: Partial<AiGenerateParams>; name: string; minX: number | null; collectionId: string | null },
): Promise<PieceResult> {
  return generatePiece(provider, {
    inputs: { mode: spec.images.length > 1 ? 'multiview' : 'single', images: spec.images },
    seed: spec.seed,
    height: null,
    minX: spec.minX,
    collectionId: spec.collectionId,
    frame: false,
    params: spec.params,
    name: spec.name,
    postprocess: false,
  })
}

/** Runs one generation as a background job and puts the result in the scene. Null if it did not finish. */
async function generatePiece(provider: AiProviderInfo, spec: PieceSpec): Promise<PieceResult> {
  const api = window.formax
  if (!api) return null
  const { inputs, description } = spec
  const jobId = `ai_${Date.now().toString(36)}`
  const prompt = inputs.prompt
  // Image tabs: the notes (Indicaciones). Rodin reads text with its images; for the rest ForMax
  // applies the sizes and proportions it understands when the model comes in.
  const notes = inputs.mode === 'text' ? '' : useAiStore.getState().notes.trim()
  const parsedNotes = notes ? parseNotes(notes) : null
  const label = description ? description.slice(0, 40) : inputs.images.length > 1 ? t('ai.multiview') : t('ai.singleView')
  // AI › Postprocess › Bake detail (local models): a dense shape without texture; it is reduced,
  // painted and baked after the import.
  const bakeDetail = spec.postprocess !== false && provider.kind === 'local' && opt('bakeDetail', false)
  const wantTexture = opt('generateTexture', false)
  const request: AiGenerateRequest = {
    jobId,
    provider: provider.id as AiGenerateRequest['provider'],
    ...inputs,
    ...(notes && provider.id === 'rodin' ? { prompt: notes } : {}),
    ...(spec.negative ? { negative: spec.negative } : {}),
    params: {
      seed: spec.seed,
      steps: opt('steps', 30),
      guidance: opt('guidance', 5),
      octreeResolution: Number(opt('octree', '384')),
      texture: bakeDetail ? false : wantTexture,
      faceCount: bakeDetail ? BAKE_DETAIL_FACES : opt('faceLimit', 40000),
      // Shape Max 2 bakes from a 1024³ voxel volume: a 1024 px atlas throws that detail away, and
      // 2048 px costs it well under 1 GB of VRAM.
      textureSize: provider.id === 'trellis2' ? Math.max(2048, Number(opt('atlasResolution', '1024'))) : Number(opt('atlasResolution', '1024')),
      // FlashVDM (ADR 0043): only ForMax Shape Medium reads it.
      ...(provider.id === 'hunyuan3d' ? { fast: opt('fastShape', true) } : {}),
      // ForMax Shape Max 2 (TRELLIS.2, ADR 0046): its own resolution and steps (12 by default, per sampler).
      ...(provider.id === 'trellis2' ? { resolution: shapeResolution(opt('shapeResolution', '1024')), steps: opt('trellis2Steps', 12) } : {}),
      ...spec.params,
    },
  }

  log('info', 'ai', `Generate with ${provider.name}: ${request.mode}, ${request.params.fast ? 'fast (FlashVDM, 5 steps)' : `${request.params.steps} steps`}, seed ${request.params.seed}`, prompt ? prompt.slice(0, 400) : undefined)
  const preview = new GenerationPreviewController(jobId, provider.name, provider.generation, { place: { height: spec.height, minX: spec.minX } })
  // The image the model is built from: the user's reference, or the one drawn from the prompt.
  let reference: { mime: string; data: Uint8Array } | null = inputs.images[0] ? { mime: inputs.images[0].mime, data: inputs.images[0].data } : null
  let stats: PieceStats | null = null
  // The preview is a pure observer: any failure inside it must never affect the job.
  const offEvents = api.ai.onEvent((ev) => {
    if (ev.type === 'image' && ev.jobId === jobId) reference = { mime: ev.mime, data: ev.data }
    if (ev.type === 'stats' && ev.jobId === jobId) stats = { seconds: ev.seconds, peakVramGb: ev.peakVramGb }
    try {
      preview.handle(ev)
    } catch (err) {
      console.warn('[ai-preview]', err)
    }
  })

  const glb = await runJob({
    labelKey: 'ai.jobLabel',
    labelParams: { provider: provider.name, label },
    run: ({ signal, setProgress }) => {
      preview.start() // when the job really starts, not while queued
      const off = api.ai.onProgress((p) => {
        if (p.jobId !== jobId) return
        setProgress(p.progress)
        // Cloud services send no stage events: the overlay shows "generating in the cloud" and their percentage.
        if (provider.kind === 'remote' && useAiStore.getState().generation?.jobId === jobId) useAiStore.getState().patchGeneration({ stage: 'cloud', progress: p.progress })
      })
      const onAbort = () => api.ai.cancel(jobId)
      signal.addEventListener('abort', onAbort, { once: true })
      // Cloud services report why they failed (key, credits…): tell the user, the job fails as usual.
      const generate = provider.kind === 'remote'
        ? () => api.ai.generate(request).catch((err: unknown) => {
            if (!signal.aborted) toast.error(t('ai.cloud.failed', { name: provider.name, reason: cloudFailure(err) }))
            throw err
          })
        : () => whileInferring(() => api.ai.generate(request))
      return generate().finally(() => {
        off()
        signal.removeEventListener('abort', onAbort)
      })
    },
  }, { desktopOnSuccess: false })
  offEvents()
  if (!glb) {
    preview.end()
    return null
  }

  try {
    const name = spec.name ?? (description ? description.slice(0, 40) : `${provider.name} ${new Date().toLocaleTimeString()}`)
    // Rest the model on the grid (generators centre it on the origin), at the style's height and row place.
    const imported = applyNotes(clayUntextured(await importModel(glb, `${name}.glb`)), parsedNotes, notes, provider)
    // Sizes in the notes win over the style's common height.
    const placed = placeContent(imported, { height: parsedNotes?.sizes.length ? null : spec.height, minX: spec.minX })
    const assetId = newId('asset')
    const tagged = withAiReference(placed.content, reference, t('ai.referenceName', { name }), prompt)
    // The roots remember their library asset: texturing them later updates it.
    const content = { ...tagged, nodes: tagged.nodes.map((n) => (tagged.rootIds.includes(n.id) ? { ...n, libraryAssetId: assetId } : n)) }
    const command = importContent(content, name)
    useDocumentStore.getState().execute(command)
    if (spec.frame) coreEvents.emit('viewport:frame', { nodeIds: content.rootIds })
    preview.finish(content.rootIds)
    void addSceneToLibrary(command.apply(createProject().scene), name, 'ai', {
      id: assetId,
      format: 'glb',
      ...(prompt ? { prompt } : {}),
      ...(spec.collectionId !== undefined ? { collectionId: spec.collectionId } : {}),
    }).catch((err) => {
      console.error('[library] could not keep the generated model', err)
      toast.error(t('library.addError'))
    })
    if (spec.frame) {
      toast.success(t('ai.generated', { name }))
      notifyDesktop(t('ai.generated', { name }))
    }
    // AI › Postprocess › Reduce polygons: generated meshes are often far denser than needed.
    // AI › Postprocess › Hard surface: flat faces and sharp edges for box-like objects (after any reduction).
    const ids = importedMeshIds()
    const postprocess = async () => {
      const targetTriangles = opt('targetTriangles', 20000)
      if (bakeDetail) {
        const size = Number(opt('bakeDetailSize', '1024'))
        for (const id of ids) await bakeGeneratedDetail(id, { targetTriangles, size, texture: wantTexture })
      } else if (opt('autoDecimate', false)) await decimateSelection({ targetTriangles, preserveUv: true, lockBorder: false }, ids)
      if (opt('autoHardSurface', false)) await hardSurfaceSelection({ planeAngle: opt('hardSurfaceAngle', 12) }, ids)
      // AI › Postprocess › Separate pieces: "two shoes" come as one mesh; each item becomes its own object.
      if (opt('autoSeparate', false)) for (const id of ids) separateObject(id, false)
    }
    // Baking may texture the model, which needs the AI lock this generation still holds: wait for it.
    if (bakeDetail) {
      await postprocess().catch((err: unknown) => {
        log('error', 'ai', 'Bake detail failed', err instanceof Error ? err.message : String(err))
        toast.error(t('ai.bakeDetail.failed'))
      })
    } else if (spec.postprocess !== false) void postprocess()
    return { bounds: placed.bounds, rootIds: content.rootIds, stats }
  } catch (err) {
    console.error(err)
    preview.end()
    toast.error(t('ai.importFailed'))
    return null
  }
}

/** Mesh nodes under the current selection (what an import just selected). */
function importedMeshIds(): string[] {
  const { history, selection } = useDocumentStore.getState()
  const nodes = history.present.scene.nodes
  const out: string[] = []
  const visit = (id: string) => {
    const n = nodes[id]
    if (!n) return
    if (n.kind === 'mesh') out.push(id)
    n.children.forEach(visit)
  }
  selection.ids.forEach(visit)
  return out
}

/** Downloads and installs a managed model as a background job. */
export async function installAiModel(id: ManagedModelId, name: string, opts: { licenseAccepted?: boolean } = {}): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  // Licenses with restrictions are accepted explicitly before downloading anything.
  const license = useAiStore.getState().models.find((m) => m.info.id === id)?.info.license
  if (license?.restrictions.length && !opts.licenseAccepted) {
    const ok = await useDialogStore.getState().askConfirm({
      title: t('aiModels.license.confirmTitle', { name }),
      description: [
        t('aiModels.license.confirmIntro', { license: license.name }),
        ...license.restrictions.map((r) => `• ${t(`aiModels.license.restriction.${r}`)}`),
        t('aiModels.license.confirmOutro'),
      ].join('\n'),
      confirmLabel: t('aiModels.license.accept'),
    })
    if (!ok) return
  }
  const ok = await runJob(
    {
      labelKey: 'aiModels.jobLabel',
      labelParams: { name },
      run: ({ signal, setProgress }) => {
        const off = api.ai.models.onProgress((p) => {
          if (p.id !== id) return
          useAiStore.getState().setInstallProgress(p)
          setProgress((p.step - 1 + (p.progress ?? 0)) / p.steps)
        })
        const onAbort = () => api.ai.models.cancel(id)
        signal.addEventListener('abort', onAbort, { once: true })
        return api.ai.models.install(id).then(() => true).finally(() => {
          off()
          signal.removeEventListener('abort', onAbort)
          useAiStore.getState().setInstallProgress(null, id)
        })
      },
    },
    { notifySuccess: true },
  )
  void checkAiHealth()
  if (!ok) void checkAiHealth()
}
