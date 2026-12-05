import { notifyDesktop } from '@/lib/notify/desktop'
import { toast } from '@/lib/notify/toast'
import { aiPromptOf, aiReferenceOf, applyTexturedMesh, setAiReference } from '@/core/commands/scene-commands'
import { primaryMesh } from '@/core/project/scene-ops'
import { emptyScene, newId } from '@/core/project/factory'
import { addNode, putMaterial, putMesh } from '@/core/project/scene-ops'
import type { MeshNode } from '@/core/project/types'
import { computeBounds, type MeshData } from '@/geometry/mesh/mesh-data'
import { fitToBounds } from '@/geometry/mesh/ops'
import { evaluateModifiers } from '@/geometry/modifiers'
import i18n from '@/i18n'
import { exportModel } from '@/io/exporters/export-model'
import { importModel } from '@/io/importers/import-model'
import { runJob } from '@/lib/jobs/queue'
import { whileInferring } from '@/stores/viewport-store'
import { useAiStore } from '@/stores/ai-store'
import { useDialogStore } from '@/stores/dialog-store'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import type { ManagedModelId } from '@shared/types/ai-models'
import { GenerationPreviewController } from './preview-controller'
import { exclusiveAiTask } from './busy'
import { activeStyle } from './generate'
import { composeNegative, composePrompt } from '@/core/ai/style'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`ai.${key}`] as T | undefined) ?? fallback

export const TEXTURE_MODEL: ManagedModelId = 'hunyuan3d-2paint'

/**
 * Reference for the look:
 * 1. the image shown in the "single" or "multiview" tab, when that tab is open: the user chose it;
 * 2. else the image the model was generated from (kept with it; for text → 3D, the drawn one);
 * 3. else any image loaded in the panel.
 */
function referenceImage(nodeId: string): { mime: string; data: Uint8Array } | null {
  const ai = useAiStore.getState()
  const panel = ai.tab === 'single' ? ai.single : ai.tab === 'multiview' ? (ai.views.front ?? Object.values(ai.views).find(Boolean)) : null
  if (panel) return panel
  const own = aiReferenceOf(getScene(), nodeId)
  if (own) return { mime: own.mime, data: own.data }
  return ai.single ?? ai.views.front ?? Object.values(ai.views).find(Boolean) ?? null
}

/** GLB with just the node's displayed geometry (modifiers applied) in object space. */
async function meshAsGlb(node: MeshNode, mesh: MeshData): Promise<Uint8Array> {
  const scene = getScene()
  const material = scene.materials[node.materialId]
  let temp = putMesh(emptyScene(), node.meshId, mesh)
  if (material) temp = putMaterial(temp, { ...material, maps: {} })
  const { modifiers: _applied, ...plain } = node
  temp = addNode(temp, { ...plain, parentId: null, children: [], transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } })
  return exportModel(temp, { format: 'glb', upAxis: 'y', scale: 1 })
}

/** Model whose engine draws reference images from a description (HunyuanDiT ships with it). */
const DRAW_MODEL: ManagedModelId = 'hunyuan3d-2mini'

/** Draws a reference image from a description with the local engine, as a background job. */
async function drawReference(prompt: string, name: string, negative?: string): Promise<{ mime: string; data: Uint8Array } | null> {
  const api = window.formax
  if (!api) return null
  const jobId = `img_${Date.now().toString(36)}`
  const preview = new GenerationPreviewController(jobId, 'HunyuanDiT', { stages: ['preprocess', 'done'], stepProgress: false, intermediatePoints: [] }, { visualParticles: false })
  const offEvents = api.ai.onEvent((ev) => {
    try {
      preview.handle(ev)
    } catch (err) {
      console.warn('[ai-preview]', err)
    }
  })
  const png = await runJob(
    {
      labelKey: 'aiTexture.drawLabel',
      labelParams: { name },
      run: async ({ signal, setProgress }) => {
        preview.start()
        const off = api.ai.onProgress((p) => p.jobId === jobId && setProgress(p.progress))
        const onAbort = () => api.ai.cancel(jobId)
        signal.addEventListener('abort', onAbort, { once: true })
        try {
          return await whileInferring(() => api.ai.image({ jobId, prompt, ...(negative ? { negative } : {}), seed: activeStyle()?.seed ?? opt('seed', 42) }))
        } finally {
          off()
          signal.removeEventListener('abort', onAbort)
        }
      },
    },
    { desktopOnSuccess: false },
  )
  offEvents()
  preview.end()
  return png ? { mime: 'image/png', data: png } : null
}

/** AI › Texture: textures the active mesh with the reference image (Hunyuan3D-2 Paint). */
export function textureSelection(): Promise<void> {
  return exclusiveAiTask('texture', runTexturing)
}

async function runTexturing(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const doc = useDocumentStore.getState()
  const scene = getScene()
  // A generated or imported model is usually a group: texture the mesh inside it.
  const id = primaryMesh(scene, doc.selection.activeId)
  const node = id ? scene.nodes[id] : undefined
  if (!node || node.kind !== 'mesh') return void toast.info(t('aiTexture.selectMesh'))
  const base = scene.meshes[node.meshId]
  if (!base) return
  const models = await api.ai.models.list()
  const ready = (id: ManagedModelId, fallback: string) => {
    const m = models.find((x) => x.info.id === id)
    if (m?.status.state === 'installed') return m
    toast.info(t(m?.status.state === 'outdated' ? 'aiModels.needsUpdate' : 'aiModels.installFirst', { name: m?.info.name ?? fallback }))
    useDialogStore.getState().setModelsOpen(true)
    return null
  }
  const entry = ready(TEXTURE_MODEL, 'Hunyuan3D-2 Paint')
  if (!entry) return

  let image = referenceImage(node.id)
  if (!image) {
    // No image to paint from (e.g. a model from the library or an import): draw one from a
    // description, prefilled with the one the model was generated from, and keep it with the model.
    const prompt = (
      await useDialogStore.getState().askPrompt({
        title: t('aiTexture.describeTitle', { name: node.name }),
        initialValue: aiPromptOf(scene, node.id) ?? '',
        placeholder: t('aiTexture.describePlaceholder'),
        confirmLabel: t('aiTexture.describeConfirm'),
        maxLength: 400,
      })
    )?.trim()
    if (!prompt) return
    if (!ready(DRAW_MODEL, 'Hunyuan3D-2 mini')) return
    // The project's style (B6.7) unless the description already carries it (one generated with it).
    const style = activeStyle()
    const full = style?.prompt.trim() && !prompt.includes(style.prompt.trim()) ? composePrompt(prompt, style) : prompt
    image = await drawReference(full, node.name, composeNegative(style))
    if (!image) return
    const tex = { id: newId('tex'), name: t('ai.referenceName', { name: node.name }), mime: image.mime, data: image.data }
    useDocumentStore.getState().execute(setAiReference(node.id, tex, full))
  }

  const display = node.modifiers?.some((m) => m.enabled) ? evaluateModifiers(base, node.modifiers) : base
  const target = computeBounds(display)
  const jobId = `tex_${Date.now().toString(36)}`
  const preview = new GenerationPreviewController(
    jobId,
    entry.info.name,
    { stages: ['preprocess', 'texture', 'done'], stepProgress: false, intermediatePoints: [] },
    { visualParticles: false },
  )
  const offEvents = api.ai.onEvent((ev) => {
    try {
      preview.handle(ev)
    } catch (err) {
      console.warn('[ai-preview]', err)
    }
  })

  const glb = await runJob({
    labelKey: 'aiTexture.jobLabel',
    labelParams: { name: node.name },
    run: async ({ signal, setProgress }) => {
      preview.start()
      const mesh = await meshAsGlb(node, display)
      const off = api.ai.onProgress((p) => p.jobId === jobId && setProgress(p.progress))
      const onAbort = () => api.ai.cancel(jobId)
      signal.addEventListener('abort', onAbort, { once: true })
      try {
        return await whileInferring(() =>
          api.ai.texture({
            jobId,
            mesh,
            image: { mime: image.mime, data: image.data },
            params: { seed: opt('seed', 42), textureSize: Number(opt('atlasResolution', '1024')), delight: opt('delight', true) },
          }),
        )
      } finally {
        off()
        signal.removeEventListener('abort', onAbort)
      }
    },
  }, { desktopOnSuccess: false })
  offEvents()
  preview.end()
  if (!glb) return

  try {
    const content = await importModel(glb, `${node.name}.glb`)
    // The largest mesh of the result is the textured object.
    const meshNodes = content.nodes.filter((n): n is MeshNode => n.kind === 'mesh')
    const best = meshNodes.sort((a, b) => (content.meshes[b.meshId]?.indices.length ?? 0) - (content.meshes[a.meshId]?.indices.length ?? 0))[0]
    const textured = best && content.meshes[best.meshId]
    const material = best && content.materials.find((m) => m.id === best.materialId)
    if (!best || !textured || !material) throw new Error('no textured mesh in result')
    const used = new Set(Object.values(material.maps))
    const textures = (content.textures ?? []).filter((tx) => used.has(tx.id))
    useDocumentStore.getState().execute(applyTexturedMesh(node.id, fitToBounds(textured, target), material, textures))
    toast.success(t('aiTexture.done', { name: node.name }))
    notifyDesktop(t('aiTexture.done', { name: node.name }))
  } catch (err) {
    console.error(err)
    toast.error(t('aiTexture.importFailed'))
  }
}
