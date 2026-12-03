import { toast } from '@kivora/nextjs'
import { importContent } from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import { createProject } from '@/core/project/factory'
import { getProvider } from '@/ai/providers/registry'
import i18n from '@/i18n'
import { importModel } from '@/io/importers/import-model'
import { runJob } from '@/lib/jobs/queue'
import { addSceneToLibrary } from '@/lib/library/library-service'
import { useAiStore, type ReferenceImage, type ReferenceView } from '@/stores/ai-store'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import type { AiGenerateRequest, AiImageInput, LocalAiProviderId } from '@shared/types/ai'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`ai.${key}`] as T | undefined) ?? fallback

/** Selected provider + its server URL (from AI options). */
export function currentProvider() {
  const provider = getProvider(opt('aiShapeModel', 'trellis'))
  const url = opt(provider.id === 'hunyuan3d' ? 'hunyuanUrl' : 'trellisUrl', provider.defaultUrl ?? '')
  return { provider, url }
}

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

/** Checks whether the selected local server answers; updates the status bar indicator. */
export async function checkAiHealth(): Promise<void> {
  const { provider, url } = currentProvider()
  useAiStore.setState({ mode: provider.kind, model: provider.name })
  if (!provider.available || !window.formax) {
    useAiStore.setState({ health: 'unknown', healthMessage: null })
    return
  }
  useAiStore.setState({ health: 'checking' })
  const res = await window.formax.ai.health(provider.id as LocalAiProviderId, url)
  useAiStore.setState({ health: res.ok ? 'ok' : 'error', healthMessage: res.message ?? null })
}

function collectInputs(): { mode: AiGenerateRequest['mode']; images: AiImageInput[]; prompt?: string } | null {
  const ai = useAiStore.getState()
  const toInput = (view: ReferenceView, img: ReferenceImage): AiImageInput => ({ view, mime: img.mime, data: img.data })
  if (ai.tab === 'text') return ai.prompt.trim() ? { mode: 'text', images: [], prompt: ai.prompt.trim() } : null
  if (ai.tab === 'single') return ai.single ? { mode: 'single', images: [toInput('front', ai.single)] } : null
  const images = (Object.entries(ai.views) as [ReferenceView, ReferenceImage][]).map(([v, img]) => toInput(v, img))
  // The front view (or the first one) goes first: it drives single-image providers.
  images.sort((a, b) => (a.view === 'front' ? -1 : b.view === 'front' ? 1 : 0))
  return images.length ? { mode: images.length > 1 ? 'multiview' : 'single', images } : null
}

/** AI › Generate model: runs the local provider as a background job and imports the GLB. */
export async function generateModel(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const { provider, url } = currentProvider()
  if (!provider.available) return void toast.info(t('ai.providerPending', { name: provider.name }))

  const inputs = collectInputs()
  if (!inputs) return void toast.info(t('ai.needInput'))
  if (inputs.mode === 'text' && !provider.capabilities.text) return void toast.info(t('ai.textNotSupported', { name: provider.name }))

  const jobId = `ai_${Date.now().toString(36)}`
  const prompt = inputs.prompt
  const label = prompt ? prompt.slice(0, 40) : inputs.images.length > 1 ? t('ai.multiview') : t('ai.singleView')
  const request: AiGenerateRequest = {
    jobId,
    provider: provider.id as LocalAiProviderId,
    baseUrl: url,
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

  const glb = await runJob({
    labelKey: 'ai.jobLabel',
    labelParams: { provider: provider.name, label },
    run: ({ signal, setProgress }) => {
      const off = api.ai.onProgress((p) => p.jobId === jobId && setProgress(p.progress))
      const onAbort = () => api.ai.cancel(jobId)
      signal.addEventListener('abort', onAbort, { once: true })
      return api.ai.generate(request).finally(() => {
        off()
        signal.removeEventListener('abort', onAbort)
      })
    },
  })
  if (!glb) return

  try {
    const name = prompt ? prompt.slice(0, 40) : `${provider.name} ${new Date().toLocaleTimeString()}`
    const content = await importModel(glb, `${name}.glb`)
    const command = importContent(content, name)
    useDocumentStore.getState().execute(command)
    coreEvents.emit('viewport:frame', { nodeIds: content.rootIds })
    void addSceneToLibrary(command.apply(createProject().scene), name, 'ai', { format: 'glb', ...(prompt ? { prompt } : {}) })
    toast.success(t('ai.generated', { name }))
  } catch (err) {
    console.error(err)
    toast.error(t('ai.importFailed'))
  }
}
