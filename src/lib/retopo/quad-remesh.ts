/**
 * Retopology › Quad remesh (B10.2): runs the managed Instant Meshes tool on the selected meshes
 * and adds the result next to each one ("<name> quads", same transform), so the original stays.
 * The tool is downloaded the first time, after the user agrees (optional: the app never needs it).
 */
import { addSiblingMesh } from '@/core/commands/scene-commands'
import { computeNormals } from '@/geometry/mesh/mesh-data'
import { meshToObj, objToMesh } from '@/geometry/mesh/obj'
import { halfSpaceBox, mirrorHalf } from '@/geometry/retopo/symmetry'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { runInWorker } from '@/lib/jobs/worker-pool'
import i18n from '@/i18n'
import { flushPendingEdits } from '@/lib/document/pending-edits'
import { runJob } from '@/lib/jobs/queue'
import { meshesOf, selectedMeshes } from '@/lib/jobs/mesh-jobs'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`retopology.${key}`] as T | undefined) ?? fallback

async function ensureTool(): Promise<boolean> {
  const api = window.formax?.quadRemesh
  if (!api) return void toast.error(t('project.desktopOnly')), false
  const status = await api.status()
  if (status.state === 'ready') return true
  if (status.state === 'unsupported') return void toast.info(t('quadRemesh.unsupported')), false
  if (status.state === 'installing') return void toast.info(t('quadRemesh.installing')), false
  const ok = await useDialogStore.getState().askConfirm({
    title: t('quadRemesh.installTitle'),
    description: t('quadRemesh.installDescription'),
    confirmLabel: t('quadRemesh.install'),
  })
  if (!ok) return false
  const id = toast.loading(t('quadRemesh.downloading', { percent: 0 }))
  const off = api.onProgress((p) => p !== null && toast.loading(t('quadRemesh.downloading', { percent: Math.round(p * 100) }), { id }))
  try {
    const result = await api.install()
    if (result.state !== 'ready') {
      toast.error(t('quadRemesh.installFailed', { error: result.error ?? result.state }), { id })
      return false
    }
    toast.success(t('quadRemesh.installed'), { id })
    return true
  } finally {
    off()
  }
}

export interface QuadRemeshRun {
  sourceId: string
  newId: string
  faces: number
  quadPercent: number
}

/**
 * Quad remesh of some meshes (selection, or `nodeIds` for agents). `interactive`: may ask to
 * download the tool; agents never trigger the download (it needs the user's consent).
 */
export async function quadRemeshMeshes(opts: { nodeIds?: readonly string[]; faces?: number; pureQuads?: boolean; symmetryX?: boolean; interactive?: boolean } = {}): Promise<QuadRemeshRun[] | { error: string }> {
  flushPendingEdits()
  const targets = opts.nodeIds ? meshesOf(opts.nodeIds) : selectedMeshes()
  if (!targets.length) return { error: 'jobs.selectMesh' }
  const api = window.formax?.quadRemesh
  if (!api) return { error: 'project.desktopOnly' }
  if (opts.interactive === false) {
    if ((await api.status()).state !== 'ready') return { error: 'quadRemesh.notInstalled' }
  } else if (!(await ensureTool())) return []
  const options = {
    faces: Math.max(16, Math.round(opts.faces ?? Number(opt('targetFaces', 5000)))),
    pureQuads: opts.pureQuads ?? opt('pureQuads', false),
    creaseDeg: opt('preserveHardEdges', true) ? 30 : 0,
    smooth: 2,
    boundaries: true,
  }
  // Symmetry (X): remesh the half x ≥ 0 (cut with Manifold) and mirror it; Instant Meshes has none.
  const symmetric = opts.symmetryX ?? opt('quadSymmetryX', false)
  const runs: QuadRemeshRun[] = []
  for (const { node, mesh } of targets) {
    let notClosed = false
    const out = await runJob({
      labelKey: 'jobs.tasks.quadRemesh',
      labelParams: { name: node.name },
      run: async ({ signal }) => {
        let input: Pick<MeshData, 'positions' | 'indices'> = mesh
        if (symmetric) {
          const cut = await runInWorker('mesh.boolean', { a: { positions: mesh.positions.slice(), indices: mesh.indices.slice() }, others: [halfSpaceBox(mesh)], op: 'intersect' }, { signal })
          if (!('mesh' in cut) || !cut.mesh) return void (notClosed = true), null
          input = cut.mesh
        }
        const half = objToMesh(await api.run(meshToObj(input), symmetric ? { ...options, faces: Math.max(16, Math.round(options.faces / 2)) } : options))
        if (!symmetric || !half.indices.length) return half
        const full = mirrorHalf({ positions: half.positions, indices: half.indices, quads: half.quadFlags })
        return { ...half, positions: full.positions, indices: full.indices, quadFlags: full.quads! }
      },
    })
    if (notClosed) {
      toast.warning(t('quadRemesh.symmetryNeedsClosed', { name: node.name }))
      continue
    }
    if (!out) continue
    if (!out.indices.length) {
      toast.warning(t('jobs.remeshEmpty', { name: node.name }))
      continue
    }
    const result = { positions: out.positions, indices: out.indices, quads: out.quadFlags }
    const { selectAfter, ...command } = addSiblingMesh(node.id, { ...result, normals: computeNormals(result) }, `${node.name} quads`, undefined, { inheritTexture: true })
    useDocumentStore.getState().execute({ ...command, labelKey: 'history.quadRemesh' })
    const faces = out.quads + out.triangles + out.others
    runs.push({ sourceId: node.id, newId: selectAfter![0]!, faces, quadPercent: faces ? Math.round((out.quads / faces) * 100) : 0 })
  }
  return runs
}

export async function quadRemeshSelection(): Promise<void> {
  const r = await quadRemeshMeshes()
  if ('error' in r) return void toast.info(t(r.error))
  const doc = useDocumentStore.getState().history.present.scene
  for (const run of r) toast.success(t('quadRemesh.done', { name: doc.nodes[run.sourceId]?.name ?? '', faces: run.faces.toLocaleString(), quads: run.quadPercent }))
}
