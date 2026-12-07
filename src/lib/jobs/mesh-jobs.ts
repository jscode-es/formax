import { toast } from '@/lib/notify/toast'
import { addLodNodes, replaceNodeMesh } from '@/core/commands/scene-commands'
import { meshTargets } from '@/core/project/scene-ops'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { SUBDIVISION_TRIANGLE_LIMIT } from '@/geometry/modifiers'
import i18n from '@/i18n'
import type { RepairOptions } from '@/geometry/repair/repair'
import { flushPendingEdits } from '@/lib/document/pending-edits'
import { useDocumentStore } from '@/stores/document-store'
import { useMeshReportStore } from '@/stores/mesh-report-store'
import type { TaskName } from '@/workers/tasks'
import { runJob } from './queue'
import { runInWorker } from './worker-pool'

/** Copies a mesh so its buffers can be transferred to a worker without detaching the document's arrays. */
export function cloneMesh(m: MeshData): MeshData {
  return {
    positions: m.positions.slice(),
    ...(m.normals ? { normals: m.normals.slice() } : {}),
    ...(m.uvs ? { uvs: m.uvs.slice() } : {}),
    ...(m.colors ? { colors: m.colors.slice() } : {}),
    ...(m.seams ? { seams: m.seams.slice() } : {}),
    ...(m.polygroups ? { polygroups: m.polygroups.slice() } : {}),
    ...(m.quads ? { quads: m.quads.slice() } : {}),
    indices: m.indices.slice(),
  }
}

export const buffers = (m: MeshData) => [m.positions.buffer, m.normals?.buffer, m.uvs?.buffer, m.colors?.buffer, m.seams?.buffer, m.polygroups?.buffer, m.quads?.buffer, m.indices.buffer].filter(Boolean) as ArrayBuffer[]

/** Selected mesh nodes with their mesh data. */
export function selectedMeshes() {
  return meshesOf(useDocumentStore.getState().selection.ids)
}

export function meshesOf(ids: readonly string[]) {
  const scene = useDocumentStore.getState().history.present.scene
  // Groups (imported / generated models) count through the meshes inside them.
  return meshTargets(scene, ids)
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

/** Print 3D › Check: analyses the selected meshes (results in the Print 3D panel). */
export async function analyzeSelection(nodeIds?: string[]): Promise<{ id: string; name: string; report: import('@/geometry/repair/analyze').MeshReport }[]> {
  const targets = nodeIds ? meshesOf(nodeIds) : selectedMeshes()
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return []
  }
  const results = await Promise.all(
    targets.map(async ({ node, mesh }) => {
      const report = await runJob({
        labelKey: 'jobs.tasks.analyze',
        labelParams: { name: node.name },
        // The analysis only reads: structured clone, the document mesh is never transferred.
        run: ({ signal, setProgress }) => runInWorker('mesh.analyze', { mesh }, { signal, onProgress: setProgress }),
      })
      if (!report) return null
      useMeshReportStore.getState().set(node.id, mesh, report)
      return { id: node.id, name: node.name, report }
    }),
  )
  const done = results.filter((r): r is NonNullable<typeof r> => !!r)
  if (done.length) {
    const bad = done.filter((r) => !r.report.watertight || r.report.smallComponents > 0 || r.report.degenerateTriangles > 0)
    if (bad.length) toast.warning(i18n.t('meshReport.toastIssues', { count: bad.length }))
    else toast.success(i18n.t('meshReport.toastOk', { count: done.length }))
  }
  return done
}

/** Print 3D › Auto repair: one undo step per mesh; the report shows before → after. */
export async function repairSelection(options: RepairOptions, nodeIds?: string[]): Promise<void> {
  const targets = nodeIds ? meshesOf(nodeIds) : selectedMeshes()
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return
  }
  await Promise.all(
    targets.map(async ({ node, mesh }) => {
      const out = await runJob({
        labelKey: 'jobs.tasks.repair',
        labelParams: { name: node.name },
        run: ({ signal, setProgress }) => {
          const copy = cloneMesh(mesh)
          return runInWorker('mesh.repair', { mesh: copy, options }, { signal, onProgress: setProgress, transfer: buffers(copy) })
        },
      })
      if (!out) return
      const r = out.report
      if (!r.removedTriangles && !r.removedComponents && !r.flippedTriangles && !r.filledHoles) {
        useMeshReportStore.getState().set(node.id, mesh, out.after)
        return void toast.info(i18n.t('meshReport.nothingToRepair', { name: node.name }))
      }
      useDocumentStore.getState().execute(replaceNodeMesh(node.id, out.mesh, 'history.repair'))
      useMeshReportStore.getState().set(node.id, out.mesh, out.after)
      toast.success(i18n.t('meshReport.repaired', { name: node.name, holes: r.filledHoles, flipped: r.flippedTriangles, pieces: r.removedComponents, removed: r.removedTriangles }))
    }),
  )
}

/**
 * Voxel remesh (B9.6): rebuilds each selected mesh on a grid (uniform topology, overlaps merged).
 * `shellThickness` > 0 hollows it instead (Print 3D). UVs are lost: the topology is new.
 */
/**
 * One level of Loop subdivision on the selected meshes, in a worker (sculpt › Subdivide). Refuses a
 * mesh that would pass SUBDIVISION_TRIANGLE_LIMIT, so the viewport keeps a size it can sculpt.
 */
export async function subdivideSelection(options: { nodeIds?: readonly string[] } = {}): Promise<void> {
  flushPendingEdits() // sculpt mode keeps strokes outside the document until now
  const targets = options.nodeIds ? meshesOf(options.nodeIds) : selectedMeshes()
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return
  }
  await Promise.all(
    targets.map(async ({ node, mesh }) => {
      const tris = mesh.indices.length / 3
      if (tris * 4 > SUBDIVISION_TRIANGLE_LIMIT) {
        toast.warning(i18n.t('jobs.subdivideLimit', { name: node.name, tris: (tris * 4).toLocaleString(), limit: SUBDIVISION_TRIANGLE_LIMIT.toLocaleString() }))
        return
      }
      const out = await runJob({
        labelKey: 'jobs.tasks.subdivide',
        labelParams: { name: node.name },
        run: ({ signal, setProgress }) => {
          const copy = cloneMesh(mesh)
          return runInWorker('mesh.subdivide', { mesh: copy }, { signal, onProgress: setProgress, transfer: buffers(copy) })
        },
      })
      if (!out) return
      useDocumentStore.getState().execute(replaceNodeMesh(node.id, out, 'history.subdivide'))
      toast.success(i18n.t('jobs.subdivided', { name: node.name, tris: (out.indices.length / 3).toLocaleString() }))
    }),
  )
}

export async function voxelRemeshSelection(voxelSize: number, options: { shellThickness?: number; nodeIds?: readonly string[]; labelKey?: string } = {}): Promise<void> {
  flushPendingEdits() // sculpt mode keeps strokes outside the document until now
  const targets = options.nodeIds ? meshesOf(options.nodeIds) : selectedMeshes()
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return
  }
  const labelKey = options.labelKey ?? 'history.voxelRemesh'
  await Promise.all(
    targets.map(async ({ node, mesh }) => {
      const out = await runJob({
        labelKey: options.shellThickness ? 'jobs.tasks.hollow' : 'jobs.tasks.voxelRemesh',
        labelParams: { name: node.name },
        run: ({ signal, setProgress }) => {
          const copy = cloneMesh(mesh)
          return runInWorker('mesh.voxelRemesh', { mesh: copy, options: { voxelSize, shellThickness: options.shellThickness } }, { signal, onProgress: setProgress, transfer: buffers(copy) })
        },
      })
      if (!out || !out.mesh.indices.length) return void (out && toast.warning(i18n.t('jobs.remeshEmpty', { name: node.name })))
      useDocumentStore.getState().execute(replaceNodeMesh(node.id, out.mesh, labelKey))
      const tris = (out.mesh.indices.length / 3).toLocaleString()
      if (out.voxelSize > voxelSize * 1.01) toast.warning(i18n.t('jobs.remeshCoarser', { name: node.name, size: out.voxelSize.toPrecision(2), tris }))
      else toast.success(i18n.t('jobs.remeshed', { name: node.name, tris }))
    }),
  )
}

/**
 * Hard surface (AI › Postprocess, Modeling › Clean-up): flat faces straightened and their edges
 * sharpened, normals hard across sharp edges. For box-like objects; one undo step per mesh.
 */
export async function hardSurfaceSelection(options: { planeAngle?: number; smoothAngle?: number } = {}, nodeIds?: string[]): Promise<void> {
  const targets = nodeIds ? meshesOf(nodeIds) : selectedMeshes()
  if (!targets.length) {
    toast.info(i18n.t('jobs.selectMesh'))
    return
  }
  await Promise.all(
    targets.map(async ({ node, mesh }) => {
      const out = await runJob({
        labelKey: 'jobs.tasks.hardSurface',
        labelParams: { name: node.name },
        run: ({ signal, setProgress }) => {
          const copy = cloneMesh(mesh)
          return runInWorker('mesh.hardSurface', { mesh: copy, options }, { signal, onProgress: setProgress, transfer: buffers(copy) })
        },
      })
      if (!out) return
      if (!out.planes) return void toast.info(i18n.t('jobs.hardSurfaceNothing', { name: node.name }))
      useDocumentStore.getState().execute(replaceNodeMesh(node.id, out.mesh, 'history.hardSurface'))
      toast.success(i18n.t('jobs.hardSurfaceDone', { name: node.name, planes: out.planes, moved: out.moved.toLocaleString() }))
    }),
  )
}
