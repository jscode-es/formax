import { notifyDesktop } from '@/lib/notify/desktop'
import { toast } from '@/lib/notify/toast'
import { applyTexturedMesh } from '@/core/commands/scene-commands'
import { primaryMesh } from '@/core/project/scene-ops'
import { emptyScene } from '@/core/project/factory'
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

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`ai.${key}`] as T | undefined) ?? fallback

export const TEXTURE_MODEL: ManagedModelId = 'hunyuan3d-2paint'

/** Reference for the look: the single image, else the front view, else any view. */
function referenceImage() {
  const ai = useAiStore.getState()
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
  const image = referenceImage()
  if (!image) return void toast.info(t('aiTexture.needImage'))

  const models = await api.ai.models.list()
  const entry = models.find((m) => m.info.id === TEXTURE_MODEL)
  if (entry?.status.state !== 'installed') {
    toast.info(t(entry?.status.state === 'outdated' ? 'aiModels.needsUpdate' : 'aiModels.installFirst', { name: entry?.info.name ?? 'Hunyuan3D-2 Paint' }))
    useDialogStore.getState().setModelsOpen(true)
    return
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
