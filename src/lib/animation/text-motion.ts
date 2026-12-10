/**
 * Animation › Animate from text with AI (ADR 0045): ForMax Motion Text (HY-Motion 1.0 Lite) makes a
 * human motion from the description, and its joints become keys on the selected humanoid armature
 * from the timeline start, the same way as motion from video (geometry/rig/mocap-retarget). One
 * undo step.
 */
import { replaceTracks } from '@/core/commands/animation-commands'
import { newId } from '@/core/project/factory'
import { retargetMocap } from '@/geometry/rig/mocap-retarget'
import { parseSmplhJson } from '@/geometry/rig/smplh'
import i18n from '@/i18n'
import { keyOptions } from '@/lib/animation/animation-mode'
import { bonesOf, targetArmature } from '@/lib/animation/motion'
import { runJob } from '@/lib/jobs/queue'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useTimelineStore } from '@/stores/timeline-store'
import { whileInferring } from '@/stores/viewport-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { MODEL_NAMES } from '@shared/ai/model-names'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)

export async function animateFromText(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const values = useOptionsStore.getState().values
  const prompt = String(values['animation.motionPrompt'] ?? '').trim()
  if (!prompt) return void toast.info(t('animation.textMotion.describe'))
  const doc = useDocumentStore.getState()
  const armatureId = targetArmature(doc.history.present.scene, doc.selection.ids)
  if (!armatureId) return void toast.info(t('animation.motion.selectArmature'))
  // HY-Motion is trained on clips of a few seconds.
  const seconds = Math.max(0.5, Math.min(12, Number(values['animation.durationSeconds'] ?? 4) || 4))
  const seed = Math.floor(Math.random() * 1_000_000)
  const jobId = newId('motion')
  let bytes: Uint8Array | null = null
  try {
    bytes = await runJob({
      labelKey: 'animation.textMotion.jobLabel',
      labelParams: { name: prompt.slice(0, 40) },
      run: async ({ signal, setProgress }) => {
        const off = api.ai.onProgress((p) => p.jobId === jobId && setProgress(p.progress))
        const onAbort = () => api.ai.cancel(jobId)
        signal.addEventListener('abort', onAbort, { once: true })
        try {
          return await whileInferring(() => api.ai.motion({ jobId, prompt, seconds, seed }))
        } finally {
          off()
          signal.removeEventListener('abort', onAbort)
        }
      },
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/MODEL_NOT_INSTALLED|MODEL_OUTDATED/.test(msg)) {
      useDialogStore.getState().setModelsOpen(true)
      return void toast.info(t('aiModels.installFirst', { name: MODEL_NAMES['hy-motion'].alias }))
    }
    return void toast.error(t('animation.textMotion.failed', { error: msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))
  }
  if (!bytes) return
  const { fps: sourceFps, frames } = parseSmplhJson(bytes)
  if (!frames.length) return void toast.error(t('animation.textMotion.failed', { error: 'no frames' }))
  // The armature may have changed while the motion was made: take the scene as it is now.
  const now = useDocumentStore.getState()
  const scene = now.history.present.scene
  if (scene.nodes[armatureId]?.kind !== 'armature') return void toast.info(t('animation.motion.selectArmature'))
  const bones = bonesOf(scene, armatureId)
  const { start, end, fps, setRange } = useTimelineStore.getState()
  const result = retargetMocap(bones, frames, { start, fps, sourceFps, rootMotion: values['animation.videoRootMotion'] !== false })
  if (!result.rotation.size) return void toast.info(t('animation.motion.notHumanoid'))
  now.execute(replaceTracks(bones.map((b) => b.id), result, { ...keyOptions(), interp: 'linear' }, { name: prompt.slice(0, 40) }))
  if (result.end > end) setRange(start, result.end)
  useWorkspaceStore.getState().revealViewport()
  toast.success(t('animation.textMotion.done', { seconds: (frames.length / sourceFps).toFixed(1), frames: result.end - start }))
}
