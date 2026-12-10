import { replaceNodeMesh, setMaterialMaps } from '@/core/commands/scene-commands'
import { bakeDetailOptions, worthBaking } from '@/core/ai/baked-detail'
import i18n from '@/i18n'
import { cloneMesh, buffers, decimateSelection } from '@/lib/jobs/mesh-jobs'
import { runJob } from '@/lib/jobs/queue'
import { runInWorker } from '@/lib/jobs/worker-pool'
import { log } from '@/lib/logging/logger'
import { toast } from '@/lib/notify/toast'
import { bakedTextures, runBakeJob } from '@/lib/uv/bake'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { textureNode } from './texture'

const meshOf = (nodeId: string) => {
  const scene = getScene()
  const node = scene.nodes[nodeId]
  return node?.kind === 'mesh' ? { node, mesh: scene.meshes[node.meshId] } : null
}

/**
 * AI › Postprocess › Bake detail on one generated mesh: keeps the dense copy, reduces the mesh to
 * the target, paints it when the texture was asked for (painting the dense mesh would be far
 * slower), gives it UVs otherwise and bakes normals and AO from the dense copy. The caller holds
 * the AI lock (texturing needs it).
 */
export async function bakeGeneratedDetail(nodeId: string, opts: { targetTriangles: number; size: number; texture: boolean }): Promise<void> {
  const start = meshOf(nodeId)
  if (!start?.mesh) return
  const high = cloneMesh(start.mesh)
  const triangles = high.indices.length / 3
  const bake = worthBaking(triangles, opts.targetTriangles)
  if (bake) await decimateSelection({ targetTriangles: opts.targetTriangles, preserveUv: true, lockBorder: false }, [nodeId])

  if (opts.texture) {
    const outcome = await textureNode({ nodeId, interactive: false })
    if ('refused' in outcome) toast.info(i18n.t(outcome.refused.key, outcome.refused.params ?? {}))
  }
  if (!bake) return

  let current = meshOf(nodeId)
  if (!current?.mesh) return
  if (!current.mesh.uvs) {
    const copy = cloneMesh(current.mesh)
    const unwrapped = await runJob({
      labelKey: 'jobs.tasks.smartUnwrap',
      labelParams: { name: current.node.name },
      run: ({ signal, setProgress }) => runInWorker('uv.smartUnwrap', { mesh: copy, options: {} }, { signal, onProgress: setProgress, transfer: buffers(copy) }),
    })
    if (!unwrapped) return
    useDocumentStore.getState().execute(replaceNodeMesh(nodeId, unwrapped, 'jobs.tasks.smartUnwrap'))
    current = meshOf(nodeId)
    if (!current?.mesh) return
  }

  const { node, mesh } = current
  const options = bakeDetailOptions(high.positions, opts.size)
  const result = await runBakeJob(mesh, high, node.name, options)
  if (!result) return
  useDocumentStore.getState().execute(setMaterialMaps(nodeId, await bakedTextures(result, node.name)))
  const coverage = result.texels ? Math.round((result.hits / result.texels) * 100) : 0
  log('info', 'ai', `Bake detail: ${triangles} → ${mesh.indices.length / 3} triangles, ${opts.size} px, ${coverage}% of texels hit the dense mesh`)
  if (coverage < 90) toast.warning(i18n.t('bake.lowCoverage', { coverage }))
  else toast.success(i18n.t('ai.bakeDetail.done', { name: node.name }))
}
