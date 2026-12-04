/**
 * "Compare with the original" (B10.4): select the original and the optimized mesh (the active
 * one); their surfaces are measured against each other in a worker and the optimized mesh shows
 * the deviation as colours (blue = on the surface, red = the largest gap).
 */
import { meshTargets } from '@/core/project/scene-ops'
import { worldMatrix } from '@/core/project/world'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { transformPositions } from '@/geometry/mesh/transform'
import i18n from '@/i18n'
import { runJob } from '@/lib/jobs/queue'
import { runInWorker } from '@/lib/jobs/worker-pool'
import { toast } from '@/lib/notify/toast'
import { useCompareStore } from '@/stores/compare-store'
import { useDocumentStore } from '@/stores/document-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)

export async function compareWithOriginal(): Promise<void> {
  const { history, selection } = useDocumentStore.getState()
  const scene = history.present.scene
  const ids = meshTargets(scene, selection.ids)
  const activeId = selection.activeId && ids.includes(selection.activeId) ? selection.activeId : ids[ids.length - 1]
  const other = ids.find((id) => id !== activeId)
  if (ids.length !== 2 || !activeId || !other) return void toast.info(t('compare.selectTwo'))
  const world = (id: string): { mesh: MeshData; name: string } => {
    const node = scene.nodes[id] as { meshId: string; name: string }
    const m = scene.meshes[node.meshId]!
    return { mesh: { positions: transformPositions(m.positions, worldMatrix(scene, id)), indices: m.indices.slice() }, name: node.name }
  }
  const original = world(other), optimized = world(activeId)
  const result = await runJob({
    labelKey: 'jobs.tasks.compare',
    labelParams: { name: optimized.name },
    run: ({ signal, setProgress }) =>
      runInWorker('mesh.compare', { original: original.mesh, optimized: optimized.mesh }, { signal, onProgress: setProgress, transfer: [original.mesh.positions.buffer, original.mesh.indices.buffer, optimized.mesh.positions.buffer, optimized.mesh.indices.buffer] as ArrayBuffer[] }),
  })
  if (!result) return
  const node = useDocumentStore.getState().history.present.scene.nodes[activeId] as { meshId: string } | undefined
  const mesh = node ? useDocumentStore.getState().history.present.scene.meshes[node.meshId] : undefined
  if (!mesh) return
  useCompareStore.setState({ entry: { nodeId: activeId, referenceName: original.name, mesh, distances: result.distances, stats: result.stats }, showHeatmap: true })
  toast.success(t('compare.done', { name: optimized.name, percent: ((result.stats.hausdorff / result.stats.size) * 100).toFixed(2) }))
}

export function clearComparison(): void {
  useCompareStore.setState({ entry: null })
}
