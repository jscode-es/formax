/**
 * AI › Image (image studio): draws reference images for modelling with the local engine and
 * hands them to the 3D inputs (one view, a view of the multiview set, or straight to "Generate").
 */
import i18n from '@/i18n'
import { toast } from '@/lib/notify/toast'
import { useAiStore, type ReferenceImage, type ReferenceView } from '@/stores/ai-store'
import { exclusiveAiTask } from './busy'
import { modelingPrompt, TURNAROUND_VIEWS } from './image-prompts'
import { activeStyle, generateModel } from './generate'
import { drawReference } from './texture'

const ai = () => useAiStore.getState()

const asReference = (name: string, mime: string, data: Uint8Array): ReferenceImage => ({ name, mime, data, previewUrl: URL.createObjectURL(new Blob([data.slice()], { type: mime })) })
/** A copy with its own preview URL (the panels revoke theirs when replaced). */
const copy = (img: ReferenceImage): ReferenceImage => asReference(img.name, img.mime, img.data)

export async function generateImages(): Promise<void> {
  const { imagePrompt, imageStyle, imageCount } = ai()
  if (!imagePrompt.trim()) return void toast.info(i18n.t('ai.image.needPrompt'))
  if (!window.formax) return void toast.error(i18n.t('project.desktopOnly'))
  await exclusiveAiTask('image', async () => {
    const style = activeStyle()
    const { prompt, negative } = modelingPrompt(imagePrompt, imageStyle, style?.prompt, style?.negative)
    const base = Math.floor(Math.random() * 1_000_000)
    const name = imagePrompt.trim().slice(0, 40)
    for (let i = 0; i < imageCount; i++) {
      try {
        const png = await drawReference(prompt, name, negative, base + i)
        if (!png) return // cancelled (or no engine): stop the run
        ai().addToGallery([asReference(`${name} ${i + 1}.png`, png.mime, png.data)])
      } catch (err) {
        console.error(err)
        toast.error(i18n.t('ai.image.failed', { error: err instanceof Error ? err.message : String(err) }))
        return
      }
    }
  })
}

/** Use an image as the "one view" input of the 3D generator. */
export function sendToSingle(img: ReferenceImage): void {
  ai().setSingle(copy(img))
  ai().setTab('single')
  ai().setStudio('model')
}

/** Use an image as one view of the multiview set (stays in the studio to pick the others). */
export function sendToView(img: ReferenceImage, view: ReferenceView): void {
  ai().setView(view, copy(img))
  ai().setTab('multiview')
  toast.success(i18n.t('ai.image.viewSet', { view: i18n.t(`ai.views.${view}`) }))
}

/** Straight to a model: the image as "one view", then Generate. */
export function modelFromImage(img: ReferenceImage): void {
  sendToSingle(img)
  void generateModel()
}

/** A turnaround sheet cut in thirds: front, side and back views of the multiview set. */
export async function splitTurnaround(img: ReferenceImage): Promise<void> {
  try {
    const bitmap = await createImageBitmap(new Blob([img.data.slice()], { type: img.mime }))
    const third = Math.floor(bitmap.width / 3)
    for (let k = 0; k < 3; k++) {
      const canvas = new OffscreenCanvas(third, bitmap.height)
      canvas.getContext('2d')!.drawImage(bitmap, k * third, 0, third, bitmap.height, 0, 0, third, bitmap.height)
      const data = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
      ai().setView(TURNAROUND_VIEWS[k]!, asReference(`${img.name.replace(/\.png$/i, '')} ${TURNAROUND_VIEWS[k]}.png`, 'image/png', data))
    }
    bitmap.close()
    ai().setTab('multiview')
    ai().setStudio('model')
    toast.success(i18n.t('ai.image.split'))
  } catch (err) {
    console.error(err)
    toast.error(i18n.t('ai.image.failed', { error: err instanceof Error ? err.message : String(err) }))
  }
}

export async function saveImage(img: ReferenceImage): Promise<void> {
  const api = window.formax
  if (!api) return
  const file = await api.fs.showSaveDialog({ title: i18n.t('ai.image.save'), defaultPath: img.name, filters: [{ name: 'PNG', extensions: ['png'] }] })
  if (!file) return
  await api.fs.writeFile(file, img.data)
  toast.success(i18n.t('ai.image.saved', { name: file.split(/[\\/]/).pop() ?? file }))
}
