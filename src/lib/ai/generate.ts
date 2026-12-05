import { notifyDesktop } from '@/lib/notify/desktop'
import { toast } from '@/lib/notify/toast'
import { clayUntextured, importContent, restOnGround, withAiReference } from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import { createProject } from '@/core/project/factory'
import { getProvider } from '@/ai/providers/registry'
import i18n from '@/i18n'
import { importModel } from '@/io/importers/import-model'
import { decimateSelection } from '@/lib/jobs/mesh-jobs'
import { runJob } from '@/lib/jobs/queue'
import { whileInferring } from '@/stores/viewport-store'
import { addSceneToLibrary } from '@/lib/library/library-service'
import { GenerationPreviewController } from './preview-controller'
import { exclusiveAiTask } from './busy'
import { useAiStore, type AiInputTab, type ReferenceImage, type ReferenceView } from '@/stores/ai-store'
import type { AiProviderInfo } from '@/ai/providers/registry'
import { useDialogStore } from '@/stores/dialog-store'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import type { AiGenerateRequest, AiImageInput, LocalAiProviderId } from '@shared/types/ai'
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
  if (provider.capabilities.image) tabs.push('single')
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
export const PROVIDER_MODEL: Record<LocalAiProviderId, ManagedModelId> = { hunyuan3d: 'hunyuan3d-2mini', trellis: 'trellis-image-large' }

/** Picks an image file for a reference slot. */
export async function pickReference(): Promise<ReferenceImage | null> {
  const api = window.formax
  if (!api) {
    toast.error(t('project.desktopOnly'))
    return null
  }
  const [file] = await api.fs.showOpenDialog({ title: t('ai.pickImage'), filters: [{ name: t('ai.images'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
  if (!file) return null
  const data = await api.fs.readFile(file)
  const ext = file.split('.').pop()?.toLowerCase()
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
  return { name: file.replace(/^.*[\\/]/, ''), mime, data, previewUrl: URL.createObjectURL(new Blob([data.slice()], { type: mime })) }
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
  const models = await window.formax.ai.models.list()
  useAiStore.setState({ models })
  const status = models.find((m) => m.info.id === PROVIDER_MODEL[provider.id as LocalAiProviderId])?.status
  useAiStore.setState({
    health: status?.state === 'installed' ? 'ok' : 'error',
    healthMessage: status?.state === 'installed' ? null : i18n.t('aiModels.notInstalled'),
  })
}

function collectInputs(): { mode: AiGenerateRequest['mode']; images: AiImageInput[]; prompt?: string } | null {
  const ai = useAiStore.getState()
  const tab = effectiveTab(ai.tab, currentProvider().provider)
  const toInput = (view: ReferenceView, img: ReferenceImage): AiImageInput => ({ view, mime: img.mime, data: img.data })
  if (tab === 'text') return ai.prompt.trim() ? { mode: 'text', images: [], prompt: ai.prompt.trim() } : null
  if (tab === 'single') return ai.single ? { mode: 'single', images: [toInput('front', ai.single)] } : null
  const images = (Object.entries(ai.views) as [ReferenceView, ReferenceImage][]).map(([v, img]) => toInput(v, img))
  // The front view (or the first one) goes first: it drives single-image providers.
  images.sort((a, b) => (a.view === 'front' ? -1 : b.view === 'front' ? 1 : 0))
  return images.length ? { mode: images.length > 1 ? 'multiview' : 'single', images } : null
}

/** AI › Generate model: runs the local provider as a background job and imports the GLB. */
export function generateModel(): Promise<void> {
  return exclusiveAiTask('generate', runGeneration)
}

async function runGeneration(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const { provider } = currentProvider()
  if (!provider.available) return void toast.info(t('ai.providerPending', { name: provider.name }))
  const models = await api.ai.models.list()
  const modelId = PROVIDER_MODEL[provider.id as LocalAiProviderId]
  const state = models.find((m) => m.info.id === modelId)?.status.state
  if (state !== 'installed') {
    toast.info(t(state === 'outdated' ? 'aiModels.needsUpdate' : 'aiModels.installFirst', { name: provider.name }))
    useDialogStore.getState().setModelsOpen(true)
    return
  }

  const inputs = collectInputs()
  if (!inputs) return void toast.info(t('ai.needInput'))
  if (inputs.mode === 'text' && !provider.capabilities.text) return void toast.info(t('ai.textNotSupported', { name: provider.name }))

  const jobId = `ai_${Date.now().toString(36)}`
  const prompt = inputs.prompt
  const label = prompt ? prompt.slice(0, 40) : inputs.images.length > 1 ? t('ai.multiview') : t('ai.singleView')
  const request: AiGenerateRequest = {
    jobId,
    provider: provider.id as LocalAiProviderId,
    ...inputs,
    params: {
      seed: opt('seed', 42),
      steps: opt('steps', 30),
      guidance: opt('guidance', 5),
      octreeResolution: Number(opt('octree', '384')),
      texture: opt('generateTexture', false),
      faceCount: opt('faceLimit', 40000),
      textureSize: Number(opt('atlasResolution', '1024')),
    },
  }

  const preview = new GenerationPreviewController(jobId, provider.name, provider.generation)
  // The preview is a pure observer: any failure inside it must never affect the job.
  // The image the model is built from: the user's reference, or the one drawn from the prompt.
  let reference: { mime: string; data: Uint8Array } | null = inputs.images[0] ? { mime: inputs.images[0].mime, data: inputs.images[0].data } : null
  const offEvents = api.ai.onEvent((ev) => {
    if (ev.type === 'image' && ev.jobId === jobId) reference = { mime: ev.mime, data: ev.data }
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
      const off = api.ai.onProgress((p) => p.jobId === jobId && setProgress(p.progress))
      const onAbort = () => api.ai.cancel(jobId)
      signal.addEventListener('abort', onAbort, { once: true })
      return whileInferring(() => api.ai.generate(request)).finally(() => {
        off()
        signal.removeEventListener('abort', onAbort)
      })
    },
  }, { desktopOnSuccess: false })
  offEvents()
  if (!glb) return void preview.end()

  try {
    const name = prompt ? prompt.slice(0, 40) : `${provider.name} ${new Date().toLocaleTimeString()}`
    // Rest the model on the grid: generators centre it on the origin.
    const imported = clayUntextured(restOnGround(await importModel(glb, `${name}.glb`)))
    const content = withAiReference(imported, reference, t('ai.referenceName', { name }), prompt)
    const command = importContent(content, name)
    useDocumentStore.getState().execute(command)
    coreEvents.emit('viewport:frame', { nodeIds: content.rootIds })
    preview.finish(content.rootIds)
    void addSceneToLibrary(command.apply(createProject().scene), name, 'ai', { format: 'glb', ...(prompt ? { prompt } : {}) })
    toast.success(t('ai.generated', { name }))
    notifyDesktop(t('ai.generated', { name }))
    // AI › Postprocess › Reduce polygons: generated meshes are often far denser than needed.
    if (opt('autoDecimate', false)) void decimateSelection({ targetTriangles: opt('targetTriangles', 20000), preserveUv: true, lockBorder: false }, importedMeshIds())
  } catch (err) {
    console.error(err)
    preview.end()
    toast.error(t('ai.importFailed'))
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
export async function installAiModel(id: ManagedModelId, name: string): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  // Licenses with restrictions are accepted explicitly before downloading anything.
  const license = useAiStore.getState().models.find((m) => m.info.id === id)?.info.license
  if (license?.restrictions.length) {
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
