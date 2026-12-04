/**
 * Retopology › Surface from points (B10.4): the selected point cloud (an imported scan or an AI
 * point cloud) becomes a closed mesh next to it, in a worker.
 */
import { addSiblingMesh } from '@/core/commands/scene-commands'
import i18n from '@/i18n'
import { runJob } from '@/lib/jobs/queue'
import { runInWorker } from '@/lib/jobs/worker-pool'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)

export async function reconstructFromPoints(): Promise<void> {
  const { history, selection } = useDocumentStore.getState()
  const scene = history.present.scene
  const node = selection.activeId ? scene.nodes[selection.activeId] : undefined
  const cloud = node?.kind === 'points' ? scene.pointClouds[node.pointsId] : undefined
  if (!node || !cloud) return void toast.info(t('reconstruct.selectPoints'))
  const voxelSize = Number(useOptionsStore.getState().values['retopology.reconstructVoxel'] ?? 0)
  const copy = { positions: cloud.positions.slice(), ...(cloud.normals ? { normals: cloud.normals.slice() } : {}) }
  const result = await runJob({
    labelKey: 'jobs.tasks.reconstruct',
    labelParams: { name: node.name },
    run: ({ signal, setProgress }) =>
      runInWorker('points.reconstruct', { cloud: copy, options: { voxelSize } }, { signal, onProgress: setProgress, transfer: [copy.positions.buffer, ...(copy.normals ? [copy.normals.buffer] : [])] as ArrayBuffer[] }),
  })
  if (!result) return
  if (!result.mesh.indices.length) return void toast.error(t('reconstruct.failed'))
  useDocumentStore.getState().execute(addSiblingMesh(node.id, result.mesh, t('reconstruct.name', { name: node.name })))
  toast.success(t(result.estimatedNormals ? 'reconstruct.doneEstimated' : 'reconstruct.done', { count: (result.mesh.indices.length / 3).toLocaleString() }))
}
