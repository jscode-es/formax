import { toast } from '@kivora/nextjs'
import { replaceNodeMesh } from '@/core/commands/scene-commands'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import i18n from '@/i18n'
import { useDocumentStore } from '@/stores/document-store'
import type { TaskName } from '@/workers/tasks'
import { runJob } from './queue'
import { runInWorker } from './worker-pool'

/** Copies a mesh so its buffers can be transferred to a worker without detaching the document's arrays. */
export function cloneMesh(m: MeshData): MeshData {
  return {
    positions: m.positions.slice(),
    ...(m.normals ? { normals: m.normals.slice() } : {}),
    ...(m.uvs ? { uvs: m.uvs.slice() } : {}),
    indices: m.indices.slice(),
  }
}

const buffers = (m: MeshData) => [m.positions.buffer, m.normals?.buffer, m.uvs?.buffer, m.indices.buffer].filter(Boolean) as ArrayBuffer[]

/** Selected mesh nodes with their mesh data. */
function selectedMeshes() {
  const { history, selection } = useDocumentStore.getState()
  const scene = history.present.scene
  return selection.ids
    .map((id) => scene.nodes[id])
    .filter((n) => n?.kind === 'mesh')
    .map((n) => ({ node: n!, mesh: scene.meshes[(n as { meshId: string }).meshId]! }))
    .filter((x) => x.mesh)
}

type MeshTask = Extract<TaskName, 'mesh.smoothNormals' | 'mesh.flatNormals' | 'uv.smartUnwrap' | 'uv.packIslands'>

/** Runs a mesh → mesh task in a worker for every selected mesh, as background jobs. */
export async function runMeshTask(task: MeshTask, labelKey: string, extra: Record<string, unknown> = {}): Promise<void> {
  const targets = selectedMeshes()
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return
  }
  await Promise.all(
    targets.map(async ({ node, mesh }) => {
      const result = await runJob({
        labelKey,
        labelParams: { name: node.name },
        run: ({ signal, setProgress }) => {
          const copy = cloneMesh(mesh)
          return runInWorker(task, { mesh: copy, ...extra } as never, { signal, onProgress: setProgress, transfer: buffers(copy) }) as Promise<MeshData>
        },
      })
      if (result) useDocumentStore.getState().execute(replaceNodeMesh(node.id, result, labelKey))
    }),
  )
}

export async function mergeSelectedByDistance(distance = 1e-4): Promise<void> {
  const targets = selectedMeshes()
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return
  }
  for (const { node, mesh } of targets) {
    const out = await runJob({
      labelKey: 'jobs.tasks.mergeByDistance',
      labelParams: { name: node.name },
      run: ({ signal, setProgress }) => {
        const copy = cloneMesh(mesh)
        return runInWorker('mesh.mergeByDistance', { mesh: copy, distance }, { signal, onProgress: setProgress, transfer: buffers(copy) })
      },
    })
    if (!out) continue
    if (out.removed > 0) useDocumentStore.getState().execute(replaceNodeMesh(node.id, out.mesh, 'jobs.tasks.mergeByDistance'))
    toast.success(i18n.t('jobs.merged', { count: out.removed, name: node.name }))
  }
}
