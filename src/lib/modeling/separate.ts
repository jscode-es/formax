/**
 * Modeling › Separate pieces: a mesh made of loose pieces (a generated pair of shoes) becomes one
 * object per piece. Also run after an AI generation with AI › Postprocess › Separate pieces.
 */
import { countPieces, separateMeshNode } from '@/core/commands/scene-commands'
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'

const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`modeling.${key}`] as T | undefined) ?? fallback

/**
 * Separates one mesh object; returns how many objects it became (1 = nothing to separate, 0 = not
 * a separable mesh). `interactive` = a person asked: says why when nothing happens.
 */
export function separateObject(id: string | null, interactive: boolean, quiet = false): number {
  const doc = useDocumentStore.getState()
  const scene = doc.history.present.scene
  const node = id ? scene.nodes[id] : undefined
  const say = (key: string, params: Record<string, unknown> = {}) => interactive && toast.info(i18n.t(key, params))
  if (!id || node?.kind !== 'mesh') return say('modeling.separateSelect'), 0
  if (node.skinId) return say('modeling.separateSkinned'), 0
  const group = opt<boolean>('separateGroup', true)
  const triangles = (scene.meshes[node.meshId]?.indices.length ?? 0) / 3
  // Together: shells whose boxes touch, and specks (under 0.5 % of the mesh) go with their neighbour.
  const options = group ? { gap: Math.max(0, Number(opt('separateGap', 0.002)) || 0), minTriangles: Math.max(8, Math.round(triangles * 0.005)) } : {}
  const pieces = countPieces(scene, id, options)
  if (pieces < 2) return say(group ? 'modeling.separateOneGrouped' : 'modeling.separateOne', { name: node.name }), pieces
  doc.execute(separateMeshNode(id, options))
  if (!quiet) toast.success(i18n.t('modeling.separated', { n: pieces, name: node.name }))
  return pieces
}
