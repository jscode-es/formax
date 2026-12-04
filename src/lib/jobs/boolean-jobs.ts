import { toast } from '@/lib/notify/toast'
import { deleteNodes, replaceNodeMesh } from '@/core/commands/scene-commands'
import type { Command } from '@/core/commands/command'
import { booleanNodes, type BooleanOp } from '@/engine/csg/boolean'
import i18n from '@/i18n'
import { useDocumentStore } from '@/stores/document-store'
import { runJob } from './queue'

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
    run: async ({ setProgress }) => {
      setProgress(null)
      // Let the UI paint the job before the synchronous CSG work.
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
