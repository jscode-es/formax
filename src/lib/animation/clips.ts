/**
 * Animation clips from the app side (ADR 0017): new / switch / rename / delete, with names asked
 * in the app's dialogs. The document commands live in core/commands/animation-commands.ts.
 */
import { activeClipId, listClips } from '@/core/animation/clips'
import { addAnimationClip, deleteAnimationClip, renameAnimationClip, selectAnimationClip } from '@/core/commands/animation-commands'
import i18n from '@/i18n'
import { useDialogStore } from '@/stores/dialog-store'
import { useDocumentStore } from '@/stores/document-store'

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const doc = () => useDocumentStore.getState()
/** Name of the first clip of scenes that never named it. */
export const defaultClipName = () => t('clips.defaultName')

export function sceneClips() {
  return listClips(doc().history.present.scene.animation, defaultClipName())
}

export async function newAnimationClip(): Promise<void> {
  const suggested = t('clips.numbered', { n: sceneClips().length + 1 })
  const name = await useDialogStore.getState().askPrompt({ title: t('clips.newTitle'), initialValue: suggested, confirmLabel: t('common.create') })
  if (!name?.trim()) return
  doc().execute(addAnimationClip(name.trim(), defaultClipName()))
}

export function selectClip(id: string): void {
  const clip = sceneClips().find((c) => c.id === id)
  if (!clip || clip.active) return
  doc().execute(selectAnimationClip(id, clip.name, defaultClipName()))
}

export async function renameActiveAnimationClip(): Promise<void> {
  const current = sceneClips()[0]!
  const name = await useDialogStore.getState().askPrompt({ title: t('clips.renameTitle'), initialValue: current.name, confirmLabel: t('common.save') })
  if (!name?.trim() || name.trim() === current.name) return
  doc().execute(renameAnimationClip(name.trim()))
}

export async function deleteActiveAnimationClip(): Promise<void> {
  const clips = sceneClips()
  const current = clips[0]!
  const ok = await useDialogStore.getState().askConfirm({
    title: t('clips.deleteTitle', { name: current.name }),
    description: t(clips.length > 1 ? 'clips.deleteDescription' : 'clips.clearDescription'),
    confirmLabel: t('clips.delete'),
    danger: true,
  })
  if (ok) doc().execute(deleteAnimationClip(current.name))
}

export const activeSceneClipId = () => activeClipId(doc().history.present.scene.animation)
