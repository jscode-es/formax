import { toast } from '@kivora/nextjs'
import { addLodNodes, replaceNodeMesh } from '@/core/commands/scene-commands'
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
  return meshesOf(useDocumentStore.getState().selection.ids)
}

function meshesOf(ids: readonly string[]) {
  const scene = useDocumentStore.getState().history.present.scene
  return ids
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

export interface DecimateSettings {
  ratio?: number
  targetTriangles?: number
  preserveUv: boolean
  lockBorder: boolean
}

/** Retopology › Decimate: reduces every selected mesh in a worker (one undo step each). */
export async function decimateSelection(settings: DecimateSettings, nodeIds?: string[]): Promise<void> {
  const targets = nodeIds ? meshesOf(nodeIds) : selectedMeshes()
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return
  }
  await Promise.all(
    targets.map(async ({ node, mesh }) => {
      const before = mesh.indices.length / 3
      const out = await runJob({
        labelKey: 'jobs.tasks.decimate',
        labelParams: { name: node.name },
        run: ({ signal, setProgress }) => {
          const copy = cloneMesh(mesh)
          return runInWorker('mesh.decimate', { mesh: copy, options: settings }, { signal, onProgress: setProgress, transfer: buffers(copy) })
        },
      })
      if (!out) return
      const after = out.mesh.indices.length / 3
      if (after >= before) return void toast.info(i18n.t('jobs.decimateNothing', { name: node.name }))
      useDocumentStore.getState().execute(replaceNodeMesh(node.id, out.mesh, 'history.decimate'))
      toast.success(i18n.t('jobs.decimated', { name: node.name, before: before.toLocaleString(), after: after.toLocaleString() }))
    }),
  )
}

/** Retopology › LODs: adds hidden "<name>_LOD1…n" siblings, each keeping `step` of the previous. */
export async function lodsForSelection(levels: number, step: number, settings: Omit<DecimateSettings, 'ratio' | 'targetTriangles'>): Promise<void> {
  const targets = selectedMeshes()
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return
  }
  for (const { node, mesh } of targets) {
    const out = await runJob({
      labelKey: 'jobs.tasks.lods',
      labelParams: { name: node.name },
      run: ({ signal, setProgress }) => {
        const copy = cloneMesh(mesh)
        return runInWorker('mesh.lods', { mesh: copy, levels, step, options: settings }, { signal, onProgress: setProgress, transfer: buffers(copy) })
      },
    })
    if (!out?.length) continue
    useDocumentStore.getState().execute(addLodNodes(node.id, out.map((l) => l.mesh)))
    toast.success(i18n.t('jobs.lodsDone', { name: node.name, count: out.length }))
  }
}
