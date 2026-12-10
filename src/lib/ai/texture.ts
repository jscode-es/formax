import { cloudAiEnabled } from './cloud-switch'
import { notifyDesktop } from '@/lib/notify/desktop'
import { toast } from '@/lib/notify/toast'
import { refreshLibraryAssetFor } from '@/lib/library/library-service'
import { aiPromptOf, aiReferenceOf, applyTexturedMesh, joinMeshNodes, setAiReference } from '@/core/commands/scene-commands'
import { separateObject } from '@/lib/modeling/separate'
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
import { exclusiveAiTask, type AiRefusal } from './busy'
import { activeStyle, cloudFailure } from './generate'
import { composeNegative, composePrompt, styleImageBytes, styleStrength } from '@/core/ai/style'
import { getProvider } from '@/ai/providers/registry'
import { isRemoteTextureProvider } from '@shared/ai/remote-providers'
import { MODEL_NAMES } from '@shared/ai/model-names'
import { currentImageModel, STYLE_IMAGE_MODEL } from './image-model'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`ai.${key}`] as T | undefined) ?? fallback

export const TEXTURE_MODEL: ManagedModelId = 'trellis2-texture'
/** Local painters the texture-model option can name (B6.8). */
const LOCAL_PAINTERS = { 'hunyuan3d-2paint': MODEL_NAMES['hunyuan3d-2paint'].alias, 'trellis2-texture': MODEL_NAMES['trellis2-texture'].alias } as const
type LocalPainter = keyof typeof LOCAL_PAINTERS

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
export async function meshAsGlb(node: MeshNode, mesh: MeshData): Promise<Uint8Array> {
  const scene = getScene()
  const material = scene.materials[node.materialId]
  let temp = putMesh(emptyScene(), node.meshId, mesh)
  if (material) temp = putMaterial(temp, { ...material, maps: {} })
  const { modifiers: _applied, ...plain } = node
  temp = addNode(temp, { ...plain, parentId: null, children: [], transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] } })
  return exportModel(temp, { format: 'glb', upAxis: 'y', scale: 1 })
}

/**
 * Draws a reference image from a description with the local image model chosen in AI › Image
 * (ADR 0034), as a background job. Throws when that model is not installed.
 */
/** Said once per session: the chosen image model does not read the style image. */
let styleImageNoticeShown = false

export async function drawReference(prompt: string, name: string, negative?: string, seed?: number): Promise<{ mime: string; data: Uint8Array } | null> {
  const api = window.formax
  if (!api) return null
  const models = await api.ai.models.list()
  useAiStore.setState({ models })
  const style = activeStyle()
  const styleImage = styleImageBytes(style)
  const model = currentImageModel(models, styleImage !== null)
  const entry = models.find((m) => m.info.id === model)
  if (entry?.status.state !== 'installed') {
    useDialogStore.getState().setModelsOpen(true)
    throw new Error(i18n.t(entry?.status.state === 'outdated' ? 'aiModels.needsUpdate' : 'aiModels.installFirst', { name: MODEL_NAMES[model].alias }))
  }
  const useStyle = styleImage !== null && model === STYLE_IMAGE_MODEL
  if (styleImage && !useStyle && !styleImageNoticeShown) {
    styleImageNoticeShown = true
    toast.info(i18n.t('ai.style.imageIgnored', { model: MODEL_NAMES[model].alias, lite: MODEL_NAMES[STYLE_IMAGE_MODEL].alias }))
  }
  const jobId = `img_${Date.now().toString(36)}`
  const preview = new GenerationPreviewController(jobId, MODEL_NAMES[model].alias, { stages: ['preprocess', 'done'], stepProgress: false, intermediatePoints: [] }, { visualParticles: false })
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
          return await whileInferring(() => api.ai.image({ jobId, model, size: Number(opt('imageSize', '1024')) || 1024, prompt, ...(negative ? { negative } : {}), ...(useStyle && styleImage ? { styleImage, styleStrength: styleStrength(style) } : {}), seed: seed ?? style?.seed ?? opt('seed', 42) }))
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

export type TextureOutcome = { ok: true; nodeId: string } | { refused: AiRefusal } | { cancelled: true }

export interface TextureOptions {
  /** Mesh (or a group containing it: its main mesh is textured). */
  nodeId: string | null
  /** Description to draw a new reference from (agents; the dialog asks for it otherwise). */
  description?: string
  /** Draw a new reference even if the model has one (agents, after a bad texture). */
  redraw?: boolean
  /** A person clicked: dialogs and notices. False for agent tools. */
  interactive: boolean
  /** Painter to use instead of AI › Texture model (AI › Compare settings). */
  painter?: string
}

/** AI › Texture: textures the active mesh with the reference image (Hunyuan3D-2 Paint). */
export function textureSelection(): Promise<void> {
  return exclusiveAiTask('texture', async () => {
    const doc = useDocumentStore.getState()
    const pieces = selectedPieces()
    if (!pieces) {
      const outcome = await textureNode({ nodeId: doc.selection.activeId, interactive: true })
      if ('refused' in outcome) toast.info(t(outcome.refused.key, outcome.refused.params))
      return
    }
    // Several pieces of one model (Separate pieces): the reference image shows them all, so they
    // are painted together as one mesh and separated again. One undo step.
    doc.setGroup({ key: `aiTexturePieces:${Date.now()}`, labelKey: 'history.aiTexture' })
    try {
      doc.execute(joinMeshNodes(pieces.active, pieces.ids, 0))
      const outcome = await textureNode({ nodeId: pieces.active, interactive: true })
      if ('refused' in outcome) toast.info(t(outcome.refused.key, outcome.refused.params))
      separateObject(pieces.active, false, true)
    } finally {
      useDocumentStore.getState().setGroup(null)
    }
  })
}

/**
 * The selection when it is two or more pieces of the same model: unskinned meshes that share one
 * material (what Separate pieces leaves). null = texture the active object alone, as always.
 */
function selectedPieces(): { active: string; ids: string[] } | null {
  const { selection } = useDocumentStore.getState()
  const scene = getScene()
  const meshes = selection.ids.map((id) => scene.nodes[id]).filter((n): n is MeshNode => n?.kind === 'mesh' && !n.skinId)
  if (meshes.length < 2 || meshes.length !== selection.ids.length) return null
  if (!meshes.every((n) => n.materialId === meshes[0]!.materialId && n.parentId === meshes[0]!.parentId)) return null
  const active = selection.activeId && meshes.some((n) => n.id === selection.activeId) ? selection.activeId : meshes.at(-1)!.id
  return { active, ids: meshes.map((n) => n.id) }
}

/** Textures one model. The caller holds the AI lock (exclusiveAiTask / tryExclusiveAiTask). */
export async function textureNode(opts: TextureOptions): Promise<TextureOutcome> {
  const api = window.formax
  if (!api) return { refused: { key: 'project.desktopOnly' } }
  const scene = getScene()
  // A generated or imported model is usually a group: texture the mesh inside it.
  const id = primaryMesh(scene, opts.nodeId)
  const node = id ? scene.nodes[id] : undefined
  if (!node || node.kind !== 'mesh') return { refused: { key: 'aiTexture.selectMesh' } }
  const base = scene.meshes[node.meshId]
  if (!base) return { refused: { key: 'aiTexture.selectMesh' } }
  const models = await api.ai.models.list()
  const missing = (id: ManagedModelId, fallback: string): AiRefusal | null => {
    const m = models.find((x) => x.info.id === id)
    if (m?.status.state === 'installed') return null
    if (opts.interactive) useDialogStore.getState().setModelsOpen(true)
    return { key: m?.status.state === 'outdated' ? 'aiModels.needsUpdate' : 'aiModels.installFirst', params: { name: m?.info.name ?? fallback } }
  }
  // Who paints: the local Hunyuan3D-2 Paint, or a cloud service with the user's key (ADR 0023).
  const choice = opts.painter ?? opt<string>('aiTextureModel', TEXTURE_MODEL)
  const cloud = isRemoteTextureProvider(choice) ? { id: choice, name: getProvider(choice).name } : null
  const localPainter: LocalPainter = choice in LOCAL_PAINTERS ? (choice as LocalPainter) : 'trellis2-texture'
  let painterName: string
  if (cloud) {
    if (!cloudAiEnabled()) {
      if (opts.interactive) useDialogStore.getState().setModelsOpen(true)
      return { refused: { key: 'ai.cloud.disabled', params: { name: cloud.name } } }
    }
    const keys = await api.ai.keys.status()
    if (!keys.configured.includes(cloud.id)) {
      if (opts.interactive) useDialogStore.getState().setModelsOpen(true)
      return { refused: { key: 'ai.cloud.noKey', params: { name: cloud.name } } }
    }
    painterName = cloud.name
  } else {
    const entry = models.find((x) => x.info.id === localPainter)
    const noPaint = missing(localPainter, LOCAL_PAINTERS[localPainter])
    if (noPaint || !entry) return { refused: noPaint ?? { key: 'aiTexture.selectMesh' } }
    painterName = entry.info.name
  }

  // People get the panel's image first (they chose it); agents the model's own unless they redraw.
  let image = opts.interactive ? referenceImage(node.id) : opts.redraw ? null : aiReferenceOf(scene, node.id)
  // Cloud services also paint from a description: no reference has to be drawn first.
  let description: string | null = null
  if (!image) {
    // No image to paint from (e.g. a model from the library or an import): draw one from a
    // description, prefilled with the one the model was generated from, and keep it with the model.
    const prompt = opts.interactive
      ? (
          await useDialogStore.getState().askPrompt({
            title: t('aiTexture.describeTitle', { name: node.name }),
            initialValue: aiPromptOf(scene, node.id) ?? '',
            placeholder: t('aiTexture.describePlaceholder'),
            // The cloud paints from the words themselves: nothing is drawn first.
            confirmLabel: cloud ? t('aiTexture.describeConfirmCloud', { name: cloud.name }) : t('aiTexture.describeConfirm'),
            maxLength: 400,
          })
        )?.trim()
      : (opts.description ?? aiPromptOf(scene, node.id) ?? '').trim().slice(0, 400)
    if (!prompt) return opts.interactive ? { cancelled: true } : { refused: { key: 'aiTexture.needDescription' } }
    // The project's style (B6.7) unless the description already carries it (one generated with it).
    const style = activeStyle()
    const full = style?.prompt.trim() && !prompt.includes(style.prompt.trim()) ? composePrompt(prompt, style) : prompt
    if (cloud) description = full
    else {
      const drawer = currentImageModel(models)
      const noDraw = missing(drawer, MODEL_NAMES[drawer].alias)
      if (noDraw) return { refused: noDraw }
      image = await drawReference(full, node.name, composeNegative(style))
      if (!image) return { cancelled: true }
      const tex = { id: newId('tex'), name: t('ai.referenceName', { name: node.name }), mime: image.mime, data: image.data }
      useDocumentStore.getState().execute(setAiReference(node.id, tex, full))
    }
  }
  const reference = image

  const display = node.modifiers?.some((m) => m.enabled) ? evaluateModifiers(base, node.modifiers) : base
  const target = computeBounds(display)
  const jobId = `tex_${Date.now().toString(36)}`
  const preview = new GenerationPreviewController(
    jobId,
    painterName,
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
      const off = api.ai.onProgress((p) => {
        if (p.jobId !== jobId) return
        setProgress(p.progress)
        if (cloud && useAiStore.getState().generation?.jobId === jobId) useAiStore.getState().patchGeneration({ stage: 'cloudTexture', progress: p.progress })
      })
      const onAbort = () => api.ai.cancel(jobId)
      signal.addEventListener('abort', onAbort, { once: true })
      const request = {
        jobId,
        mesh,
        ...(reference ? { image: { mime: reference.mime, data: reference.data } } : {}),
        ...(description ? { prompt: description } : {}),
        ...(cloud ? { provider: cloud.id } : { model: localPainter }),
        params: { seed: opt('seed', 42), textureSize: Number(opt('atlasResolution', '1024')), delight: opt('delight', true), resolution: Number(opt('trellisResolution', '512')) },
      }
      try {
        if (!cloud) return await whileInferring(() => api.ai.texture(request))
        // Cloud services say why they failed (key, credits…): tell the user; the job fails as usual.
        return await api.ai.texture(request).catch((err: unknown) => {
          if (!signal.aborted) toast.error(t('ai.cloud.failed', { name: cloud.name, reason: cloudFailure(err) }))
          throw err
        })
      } finally {
        off()
        signal.removeEventListener('abort', onAbort)
      }
    },
  }, { desktopOnSuccess: false })
  offEvents()
  preview.end()
  if (!glb) return { cancelled: true }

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
    void refreshLibraryAssetFor(node.id)
    toast.success(t('aiTexture.done', { name: node.name }))
    notifyDesktop(t('aiTexture.done', { name: node.name }))
    return { ok: true, nodeId: node.id }
  } catch (err) {
    console.error(err)
    if (opts.interactive) toast.error(t('aiTexture.importFailed'))
    return { refused: { key: 'aiTexture.importFailed' } }
  }
}
