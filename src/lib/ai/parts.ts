/**
 * Parts with AI (ADR 0045), with ForMax Parts (Hunyuan3D-Part):
 * - Divide into parts (P3-SAM): the model labels every triangle of the active object with a part
 *   and the object becomes one object per part (geometry/mesh/separate › splitByLabels), keeping
 *   its material, UVs and colours. One undo step.
 * - Complete parts (X-Part): every part comes back as a new closed mesh, imported as a group in
 *   the object's place (the original stays). One undo step.
 */
import { Matrix4, Euler, Quaternion, Vector3 } from 'three'
import { importContent, separateMeshNode, setTransform } from '@/core/commands/scene-commands'
import { newId } from '@/core/project/factory'
import { worldMatrix } from '@/core/project/world'
import type { MeshNode } from '@/core/project/types'
import { evaluateModifiers } from '@/geometry/modifiers'
import i18n from '@/i18n'
import { importModel } from '@/io/importers/import-model'
import { runJob } from '@/lib/jobs/queue'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { whileInferring } from '@/stores/viewport-store'
import { MODEL_NAMES } from '@shared/ai/model-names'
import type { AiPartsRequest } from '@shared/types/ai'
import { exclusiveAiTask } from './busy'
import { meshAsGlb } from './texture'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const NAME = MODEL_NAMES['hunyuan3d-part'].alias

/** The active mesh object, or a notice saying why there is none. */
function activeMesh(): MeshNode | null {
  const { selection } = useDocumentStore.getState()
  const node = selection.activeId ? getScene().nodes[selection.activeId] : undefined
  if (node?.kind !== 'mesh') return toast.info(t('ai.parts.selectMesh')), null
  if (node.skinId) return toast.info(t('ai.parts.skinned')), null
  return node
}

/** Runs one request on the engine as a background job; null when it did not finish. */
async function runParts(node: MeshNode, mode: AiPartsRequest['mode'], glb: Uint8Array): Promise<Uint8Array | null> {
  const api = window.formax
  if (!api) return null
  const jobId = newId('parts')
  const seed = Number(useOptionsStore.getState().values['ai.seed'] ?? 42) || 0
  try {
    return await runJob(
      {
        labelKey: mode === 'segment' ? 'ai.parts.segmentLabel' : 'ai.parts.completeLabel',
        labelParams: { name: node.name },
        run: async ({ signal, setProgress }) => {
          const off = api.ai.onProgress((p) => p.jobId === jobId && setProgress(p.progress))
          const onAbort = () => api.ai.cancel(jobId)
          signal.addEventListener('abort', onAbort, { once: true })
          try {
            return await whileInferring(() => api.ai.parts({ jobId, mode, mesh: glb, params: { seed, octreeResolution: 512 } }))
          } finally {
            off()
            signal.removeEventListener('abort', onAbort)
          }
        },
      },
      { desktopOnSuccess: mode === 'complete' },
    )
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/MODEL_NOT_INSTALLED|MODEL_OUTDATED/.test(msg)) {
      useDialogStore.getState().setModelsOpen(true)
      toast.info(t('aiModels.installFirst', { name: NAME }))
      return null
    }
    toast.error(t('ai.parts.failed', { name: node.name, error: msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))
    return null
  }
}

/** The displayed geometry of a node (modifiers applied) and its GLB in object space. */
async function shownMesh(node: MeshNode) {
  const mesh = getScene().meshes[node.meshId]
  if (!mesh) return null
  const shown = node.modifiers?.length ? evaluateModifiers(mesh, node.modifiers) : mesh
  return { shown, glb: await meshAsGlb(node, shown) }
}

/** Modeling › Divide into parts with AI (P3-SAM). */
export function divideIntoParts(): Promise<void> {
  return exclusiveAiTask('generate', async () => {
    const node = activeMesh()
    if (!node) return
    const input = await shownMesh(node)
    if (!input) return
    const bytes = await runParts(node, 'segment', input.glb)
    if (!bytes) return
    const { labels } = JSON.parse(new TextDecoder().decode(bytes)) as { labels?: number[] }
    const triangles = input.shown.indices.length / 3
    if (!Array.isArray(labels) || labels.length !== triangles) return void toast.error(t('ai.parts.failed', { name: node.name, error: 'labels' }))
    // The object may have changed while the model worked: the labels belong to the old triangles.
    const now = getScene().nodes[node.id]
    if (now?.kind !== 'mesh' || now.meshId !== node.meshId) return void toast.info(t('ai.parts.changed'))
    const parts = new Set(labels.filter((l) => l >= 0)).size
    if (parts < 2) return void toast.info(t('ai.parts.onePart', { name: node.name }))
    useDocumentStore.getState().execute(separateMeshNode(node.id, { labels, minTriangles: Math.max(8, Math.round(triangles * 0.002)) }))
    const made = useDocumentStore.getState().selection.ids.length
    toast.success(t('ai.parts.divided', { n: made, name: node.name }))
  })
}

/** Modeling › Complete parts with AI (X-Part): a group of closed parts in the object's place. */
export function completeParts(): Promise<void> {
  return exclusiveAiTask('generate', async () => {
    const node = activeMesh()
    if (!node) return
    const input = await shownMesh(node)
    if (!input) return
    const glb = await runParts(node, 'complete', input.glb)
    if (!glb) return
    const name = t('ai.parts.groupName', { name: node.name })
    const content = await importModel(glb, `${name}.glb`)
    const doc = useDocumentStore.getState()
    doc.execute(importContent(content, name))
    // The parts come in the object's own space: put the group where the object is in the world.
    const m = new Matrix4().fromArray(Array.from(worldMatrix(getScene(), node.id)))
    const position = new Vector3()
    const quaternion = new Quaternion()
    const scale = new Vector3()
    m.decompose(position, quaternion, scale)
    const rotation = new Euler().setFromQuaternion(quaternion, 'XYZ')
    for (const id of content.rootIds) {
      doc.execute(setTransform(id, { position: [position.x, position.y, position.z], rotation: [rotation.x, rotation.y, rotation.z], scale: [scale.x, scale.y, scale.z] }))
    }
    doc.selectMany(content.rootIds)
    toast.success(t('ai.parts.completed', { name: node.name }))
  })
}
