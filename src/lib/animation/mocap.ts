/**
 * Animation › Import motion capture (B12.3): a BVH file becomes an armature with its keys from
 * the timeline start (resampled to the timeline's fps; units guessed from the skeleton's
 * height). One undo step.
 */
import { addMocap } from '@/core/commands/animation-commands'
import { coreEvents } from '@/core/events/emitter'
import i18n from '@/i18n'
import { bvhToClip, parseBvh } from '@/io/importers/bvh'
import { toast } from '@/lib/notify/toast'
import { useDocumentStore } from '@/stores/document-store'
import { useTimelineStore } from '@/stores/timeline-store'

const t = (k: string, o: Record<string, unknown> = {}) => i18n.t(k, o)

export async function importMocap(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const [file] = await api.fs.showOpenDialog({ title: t('tools.importMocap'), multiple: false, filters: [{ name: 'BVH', extensions: ['bvh'] }] })
  if (!file) return
  const name = file.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '')
  try {
    const bytes = await api.fs.readFile(file)
    const bvh = parseBvh(new TextDecoder().decode(bytes))
    const { start, end, fps, setRange } = useTimelineStore.getState()
    const clip = bvhToClip(bvh, fps)
    const command = addMocap(name, clip, start)
    useDocumentStore.getState().execute(command)
    const last = start + (clip.frames[clip.frames.length - 1] ?? 0)
    if (last > end) setRange(start, last)
    coreEvents.emit('viewport:frame', { nodeIds: command.selectAfter ?? [] })
    toast.success(t('animation.mocap.done', { name, bones: clip.bones.length, frames: clip.frames.length, seconds: (bvh.frameCount * bvh.frameTime).toFixed(1) }))
  } catch (err) {
    console.error(err)
    toast.error(t('animation.mocap.failed', { name, error: err instanceof Error ? err.message : String(err) }))
  }
}
