/**
 * Animation › Motion from video (B12.3, ADR 0040): ForMax Motion reads the actor's joints in a
 * video file (local model, Python engine) and they become keys on the selected humanoid armature
 * from the timeline start (geometry/rig/mocap-retarget). One undo step.
 */
import { replaceTracks } from '@/core/commands/animation-commands'
import { newId } from '@/core/project/factory'
import { parsePoseJson, retargetMocap } from '@/geometry/rig/mocap-retarget'
import i18n from '@/i18n'
import { keyOptions } from '@/lib/animation/animation-mode'
import { bonesOf, targetArmature } from '@/lib/animation/motion'
import { runJob } from '@/lib/jobs/queue'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useOptionsStore } from '@/stores/options-store'
import { useTimelineStore } from '@/stores/timeline-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)
const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'avi', 'mkv', 'webm']

export async function importVideoMotion(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const doc = useDocumentStore.getState()
  const armatureId = targetArmature(doc.history.present.scene, doc.selection.ids)
  if (!armatureId) return void toast.info(t('animation.motion.selectArmature'))
  const [file] = await api.fs.showOpenDialog({ title: t('animation.video.pick'), multiple: false, filters: [{ name: t('animation.video.files'), extensions: VIDEO_EXTENSIONS }] })
  if (!file) return
  const name = file.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '')
  const maxSeconds = Number(useOptionsStore.getState().values['animation.videoMaxSeconds'] ?? 30) || 30
  const jobId = newId('pose')
  let bytes: Uint8Array | null = null
  try {
    bytes = await runJob({
      labelKey: 'animation.video.jobLabel',
      labelParams: { name },
      run: async ({ signal, setProgress }) => {
        const off = api.ai.onProgress((p) => p.jobId === jobId && setProgress(p.progress))
        const onAbort = () => api.ai.cancel(jobId)
        signal.addEventListener('abort', onAbort, { once: true })
        try {
          return await api.ai.pose({ jobId, video: file, maxSeconds })
        } finally {
          off()
          signal.removeEventListener('abort', onAbort)
        }
      },
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/MODEL_NOT_INSTALLED/.test(msg)) return void toast.info(t('animation.video.notInstalled'))
    return void toast.error(t('animation.video.failed', { name, error: msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') }))
  }
  if (!bytes) return
  const { fps: sourceFps, frames } = parsePoseJson(bytes)
  // The armature may have changed while the video was read: take the scene as it is now.
  const now = useDocumentStore.getState()
  const scene = now.history.present.scene
  if (scene.nodes[armatureId]?.kind !== 'armature') return void toast.info(t('animation.motion.selectArmature'))
  const bones = bonesOf(scene, armatureId)
  const { start, end, fps, setRange } = useTimelineStore.getState()
  const result = retargetMocap(bones, frames, { start, fps, sourceFps, rootMotion: useOptionsStore.getState().values['animation.videoRootMotion'] !== false })
  if (!result.rotation.size) return void toast.info(t('animation.motion.notHumanoid'))
  now.execute(replaceTracks(bones.map((b) => b.id), result, { ...keyOptions(), interp: 'linear' }, { name }))
  if (result.end > end) setRange(start, result.end)
  useWorkspaceStore.getState().revealViewport()
  toast.success(t('animation.video.done', { name, seconds: (frames.length / sourceFps).toFixed(1), frames: result.end - start }))
}
