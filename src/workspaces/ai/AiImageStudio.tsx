'use client'

import { Box, Download, Image as ImageIcon, Scissors, Sparkles, X } from 'lucide-react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Textarea } from '@kivora/nextjs'
import { AiTaskButton } from '@/components/ai/AiTaskButton'
import { GALLERY_DRAG_TYPE } from '@/components/ai/useImageDrop'
import { AppSelect } from '@/components/ui/AppSelect'
import { NumberInput } from '@/components/ui/NumberInput'
import { modelFromImage, saveImage, splitTurnaround, sendToSingle, sendToView } from '@/lib/ai/image-studio'
import { executeCommand } from '@/lib/commands/app-commands'
import { IMAGE_MODEL_OPTION, installedIds, pickImageModel } from '@/lib/ai/image-model'
import { useAiStore, type ImageStyle, type ReferenceImage, type ReferenceView } from '@/stores/ai-store'
import { useDialogStore } from '@/stores/dialog-store'
import { useOptionsStore } from '@/stores/options-store'
import { MODEL_NAMES } from '@shared/ai/model-names'
import { IMAGE_MODEL_IDS } from '@shared/types/ai-models'

const STYLES: ImageStyle[] = ['object', 'front', 'turnaround']

/** Model picker: "auto" or one of the local image models, marking those not installed. */
function ImageModelPicker() {
  const { t } = useTranslation()
  const models = useAiStore((s) => s.models)
  const choice = useOptionsStore((s) => (s.values[IMAGE_MODEL_OPTION] as string | undefined) ?? 'auto')
  const setValue = useOptionsStore((s) => s.setValue)
  useEffect(() => {
    // Fresh install states when the studio opens (installs happen in the models dialog).
    void window.formax?.ai.models.list().then((list) => useAiStore.setState({ models: list }))
  }, [])
  const installed = installedIds(models)
  const label = (id: string) => (id === 'auto' ? t('options.choices.imageAuto') : `${MODEL_NAMES[id as keyof typeof MODEL_NAMES].alias}${installed.has(id) ? '' : ` · ${t('ai.image.notInstalled')}`}`)
  const options = ['auto', ...IMAGE_MODEL_IDS].map((id) => ({ value: id, label: label(id) }))
  const resolved = pickImageModel(choice, installed)
  return (
    <>
      <div className="option-row">
        <span className="option-label">{t('ai.image.model')}</span>
        <AppSelect aria-label={t('ai.image.model')} isSearchable={false} options={options} value={{ value: choice, label: label(choice) }} onChange={(o) => o && setValue(IMAGE_MODEL_OPTION, o.value)} />
      </div>
      {!installed.has(resolved) && (
        <p className="option-note">
          {t('ai.image.installHint', { name: MODEL_NAMES[resolved].alias })}{' '}
          <Button size="sm" variant="outline" onClick={() => useDialogStore.getState().setModelsOpen(true)}>
            {t('ai.image.manageModels')}
          </Button>
        </p>
      )}
    </>
  )
}
const VIEWS: ReferenceView[] = ['front', 'back', 'left', 'right', 'top']

/** One generated image with what can be done with it. */
function GalleryItem({ img, index }: { img: ReferenceImage; index: number }) {
  const { t } = useTranslation()
  const remove = useAiStore((s) => s.removeFromGallery)
  return (
    <div className="ai-gallery-item">
      <div className="ai-gallery-thumb" title={img.name}>
        {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
        <img
          src={img.previewUrl}
          alt={img.name}
          draggable
          onDragStart={(e) => {
            // Dragged onto a reference slot (one view, multiview, batch) it is used there.
            e.dataTransfer.setData(GALLERY_DRAG_TYPE, String(index))
            e.dataTransfer.effectAllowed = 'copy'
          }}
        />
        <button type="button" className="drop-slot-clear" aria-label={t('ai.image.remove')} onClick={() => remove(index)}>
          <Icon icon={X} size={12} />
        </button>
      </div>
      <div className="ai-gallery-actions">
        <Button size="sm" variant="default" onClick={() => modelFromImage(img)} title={t('ai.image.toModelHint')}>
          <Icon icon={Box} size={12} /> {t('ai.image.toModel')}
        </Button>
        <Button size="sm" variant="outline" onClick={() => sendToSingle(img)}>
          <Icon icon={ImageIcon} size={12} /> {t('ai.image.useSingle')}
        </Button>
        <AppSelect
          aria-label={t('ai.image.useView')}
          isSearchable={false}
          placeholder={t('ai.image.useView')}
          options={VIEWS.map((v) => ({ value: v, label: t(`ai.views.${v}`) }))}
          value={null}
          onChange={(o) => o && sendToView(img, o.value as ReferenceView)}
        />
        <div className="ai-gallery-row">
          <Button size="sm" variant="outline" onClick={() => void splitTurnaround(img)} title={t('ai.image.splitHint')}>
            <Icon icon={Scissors} size={12} /> {t('ai.image.splitButton')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void saveImage(img)} title={t('ai.image.save')}>
            <Icon icon={Download} size={12} />
          </Button>
        </div>
      </div>
    </div>
  )
}

/** AI › Image: reference images made for modelling, sent to the 3D inputs in one click. */
export function AiImageStudio() {
  const { t } = useTranslation()
  const { imagePrompt, setImagePrompt, imageStyle, setImageStyle, imageCount, setImageCount, gallery, clearGallery } = useAiStore()
  return (
    <div className="ai-image-studio">
      <Textarea value={imagePrompt} onChange={(e) => setImagePrompt(e.currentTarget.value)} placeholder={t('ai.image.promptPlaceholder')} minRows={4} autoResize showCount maxLength={600} />
      <ImageModelPicker />
      <div className="option-row">
        <span className="option-label">{t('ai.image.style')}</span>
        <AppSelect
          aria-label={t('ai.image.style')}
          isSearchable={false}
          options={STYLES.map((s) => ({ value: s, label: t(`ai.image.styles.${s}`) }))}
          value={{ value: imageStyle, label: t(`ai.image.styles.${imageStyle}`) }}
          onChange={(o) => o && setImageStyle(o.value as ImageStyle)}
        />
      </div>
      <div className="option-row">
        <span className="option-label">{t('ai.image.count')}</span>
        <NumberInput className="option-number" value={imageCount} min={1} max={4} step={1} ariaLabel={t('ai.image.count')} onCommit={setImageCount} />
      </div>
      <p className="option-note">{t(`ai.image.notes.${imageStyle}`)}</p>
      <AiTaskButton task="image" className="ai-generate" onClick={() => executeCommand('ai.generateImages')}>
        <Icon icon={Sparkles} size={14} />
        {imageCount > 1 ? t('ai.image.generateMany', { n: imageCount }) : t('ai.image.generate')}
      </AiTaskButton>
      {gallery.length === 0 ? (
        <p className="option-note">{t('ai.image.empty')}</p>
      ) : (
        <>
          <div className="ai-gallery">
            {gallery.map((img, i) => (
              <GalleryItem key={img.previewUrl} img={img} index={i} />
            ))}
          </div>
          <button type="button" className="link-button" onClick={clearGallery}>
            {t('ai.image.clear', { n: gallery.length })}
          </button>
        </>
      )}
    </div>
  )
}
