/**
 * Retopology › Quad remesh (B10.2): runs the managed Instant Meshes tool on the selected meshes
 * and adds the result next to each one ("<name> quads", same transform), so the original stays.
 * The tool is downloaded the first time, after the user agrees (optional: the app never needs it).
 */
import { addSiblingMesh } from '@/core/commands/scene-commands'
import { computeNormals } from '@/geometry/mesh/mesh-data'
import { meshToObj, objToMesh } from '@/geometry/mesh/obj'
import i18n from '@/i18n'
import { flushPendingEdits } from '@/lib/document/pending-edits'
import { runJob } from '@/lib/jobs/queue'
import { selectedMeshes } from '@/lib/jobs/mesh-jobs'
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

export async function quadRemeshSelection(): Promise<void> {
  flushPendingEdits()
  const targets = selectedMeshes()
  if (!targets.length) return void toast.info(t('jobs.selectMesh'))
  if (!(await ensureTool())) return
  const api = window.formax!.quadRemesh
  const options = {
    faces: Math.max(16, Math.round(Number(opt('targetFaces', 5000)))),
    pureQuads: opt('pureQuads', false),
    creaseDeg: opt('preserveHardEdges', true) ? 30 : 0,
    smooth: 2,
    boundaries: true,
  }
  for (const { node, mesh } of targets) {
    const out = await runJob({
      labelKey: 'jobs.tasks.quadRemesh',
      labelParams: { name: node.name },
      run: async () => objToMesh(await api.run(meshToObj(mesh), options)),
    })
    if (!out) continue
    if (!out.indices.length) {
      toast.warning(t('jobs.remeshEmpty', { name: node.name }))
      continue
    }
    const result = { positions: out.positions, indices: out.indices }
    const name = `${node.name} quads`
    const { selectAfter: _keep, ...command } = addSiblingMesh(node.id, { ...result, normals: computeNormals(result) }, name)
    useDocumentStore.getState().execute({ ...command, labelKey: 'history.quadRemesh' })
    const faces = out.quads + out.triangles + out.others
    toast.success(t('quadRemesh.done', { name: node.name, faces: faces.toLocaleString(), quads: faces ? Math.round((out.quads / faces) * 100) : 0 }))
  }
}
