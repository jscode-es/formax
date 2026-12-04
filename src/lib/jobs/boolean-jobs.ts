import { toast } from '@/lib/notify/toast'
import { deleteNodes, replaceNodeMesh } from '@/core/commands/scene-commands'
import type { Command } from '@/core/commands/command'
import { booleanNodes, type BooleanOp } from '@/engine/csg/boolean'
import i18n from '@/i18n'
import { useDocumentStore } from '@/stores/document-store'
import { runJob } from './queue'
import { runInWorker } from './worker-pool'
import { worldMatrix } from '@/engine/csg/boolean'
import { computeNormals, type MeshData } from '@/geometry/mesh/mesh-data'
import type { Scene } from '@/core/project/types'

/** Modeling › Boolean: active object = A, other selected meshes = B (removed afterwards). */
export async function runBoolean(op: BooleanOp): Promise<void> {
  const { history, selection } = useDocumentStore.getState()
  const scene = history.present.scene
  const a = selection.activeId
  const bs = selection.ids.filter((id) => id !== a && scene.nodes[id]?.kind === 'mesh')
  if (!a || scene.nodes[a]?.kind !== 'mesh' || bs.length === 0) {
    toast.info(i18n.t('modeling.booleanSelect'))
    return
  }
  const result = await runJob({
    labelKey: `jobs.tasks.boolean.${op}`,
    labelParams: { name: scene.nodes[a]!.name },
    run: async ({ signal, setProgress }) => {
      setProgress(null)
      // Manifold first (exact, watertight); open meshes fall back to the BSP engine.
      const exact = await manifoldNodes(scene, a, bs, op, signal)
      if (exact) return exact
      await new Promise((r) => setTimeout(r, 16))
      return booleanNodes(scene, a, bs, op)
    },
  })
  if (!result) return
  if (result.indices.length === 0) {
    toast.info(i18n.t('modeling.booleanEmpty'))
    return
  }
  const replace = replaceNodeMesh(a, result, `history.boolean`)
  const remove = deleteNodes(bs)
  const command: Command = {
    labelKey: 'history.boolean',
    selectAfter: [a],
    apply: (s) => remove.apply(replace.apply(s)),
  }
  useDocumentStore.getState().execute(command)
}

/**
 * Boolean with Manifold in the worker, every operand moved into A's local space. Null when an
 * operand is not a closed solid (the BSP engine handles those), with a note to the user.
 */
async function manifoldNodes(scene: Scene, a: string, bs: readonly string[], op: BooleanOp, signal: AbortSignal): Promise<MeshData | null> {
  const meshOf = (id: string) => {
    const n = scene.nodes[id]
    return n?.kind === 'mesh' ? scene.meshes[n.meshId] : undefined
  }
  const toA = worldMatrix(scene, a).invert()
  const inA = (id: string) => {
    const m = meshOf(id)!
    const matrix = toA.clone().multiply(worldMatrix(scene, id)).elements
    const p = m.positions
    const out = new Float32Array(p.length)
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!
      out[i] = matrix[0]! * x + matrix[4]! * y + matrix[8]! * z + matrix[12]!
      out[i + 1] = matrix[1]! * x + matrix[5]! * y + matrix[9]! * z + matrix[13]!
      out[i + 2] = matrix[2]! * x + matrix[6]! * y + matrix[10]! * z + matrix[14]!
    }
    return { positions: out, indices: m.indices.slice() }
  }
  const am = meshOf(a)!
  const payload = { a: { positions: am.positions.slice(), indices: am.indices.slice() }, others: bs.map(inA), op }
  const transfer = [payload.a.positions.buffer, payload.a.indices.buffer, ...payload.others.flatMap((m) => [m.positions.buffer, m.indices.buffer])]
  const out = (await runInWorker('mesh.boolean', payload, { signal, transfer })) as { mesh?: { positions: Float32Array; indices: Uint32Array }; notManifold?: number }
  if (!out.mesh) {
    const which = out.notManifold === 0 ? a : bs[(out.notManifold ?? 1) - 1]
    toast.info(i18n.t('modeling.booleanOpen', { name: scene.nodes[which ?? a]?.name ?? '' }))
    return null
  }
  return { ...out.mesh, normals: computeNormals(out.mesh) }
}
