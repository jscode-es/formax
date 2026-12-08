'use client'

import { CircleAlert, ImagePlus, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, Switch, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { getProvider } from '@/ai/providers/registry'
import { AiTaskButton } from '@/components/ai/AiTaskButton'
import { GALLERY_DRAG_TYPE, useImageDrop } from '@/components/ai/useImageDrop'
import { NumberInput } from '@/components/ui/NumberInput'
import { planBatch } from '@/core/ai/style'
import { effectiveTab, pickReference, pickReferences, supportedTabs } from '@/lib/ai/generate'
import { MULTIVIEW_MODEL, selectInputTab } from '@/lib/ai/multiview-switch'
import { AiStylePicker } from './AiStylePicker'
import { AiImageStudio } from './AiImageStudio'
import { imageReport } from '@/lib/ai/image-prep'
import type { PrepIssue } from '@/geometry/raster/image-prep'
import { useOptionsStore } from '@/stores/options-store'
import { MAX_BATCH_IMAGES, useAiStore, type AiInputTab, type AiStudio, type ReferenceImage, type ReferenceView } from '@/stores/ai-store'

const VIEWS: ReferenceView[] = ['front', 'back', 'left', 'right', 'top']

function DropSlot({ label, image, onPick, onClear, onDropImages, tall }: { label: string; image?: ReferenceImage | null; onPick: () => void; onClear: () => void; onDropImages: (images: ReferenceImage[]) => void; tall?: boolean }) {
  const { t } = useTranslation()
  const { dragging, handlers } = useImageDrop(onDropImages)
  return (
    <div className={tall ? 'drop-slot-wrap tall' : 'drop-slot-wrap'} {...handlers}>
      <button type="button" className={`${image ? 'drop-slot filled' : 'drop-slot'}${dragging ? ' dragover' : ''}`} onClick={onPick} title={image?.name}>
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- local object URL preview
          <img src={image.previewUrl} alt={label} draggable={false} />
        ) : (
          <Icon icon={ImagePlus} size={18} strokeWidth={1.5} />
        )}
        <span>{label}</span>
      </button>
      {image && !tall && <IssueMark image={image} />}
      {image && (
        <button type="button" className="drop-slot-clear" aria-label={t('ai.removeImage')} onClick={onClear}>
          <Icon icon={X} size={12} />
        </button>
      )}
    </div>
  )
}

/** Issues found in a reference image (null while checking or when it cannot be read). */
function useImageIssues(image?: ReferenceImage | null): PrepIssue[] | null {
  const [issues, setIssues] = useState<{ url: string; list: PrepIssue[] } | null>(null)
  useEffect(() => {
    if (!image) return
    let alive = true
    void imageReport(image).then((r) => alive && r && setIssues({ url: image.previewUrl, list: r.issues }))
    return () => {
      alive = false
    }
  }, [image])
  return image && issues?.url === image.previewUrl ? issues.list : null
}

/** List of the checks for the single image. */
function ImageChecks({ image }: { image: ReferenceImage | null }) {
  const { t } = useTranslation()
  const issues = useImageIssues(image)
  // Only problems are shown: an image without issues needs no message.
  if (!image || !issues?.length) return null
  return (
    <ul className="image-checks">
      {issues.map((i) => (
        <li key={i}>
          <Icon icon={CircleAlert} size={13} /> {t(`ai.prepIssues.${i}`)}
        </li>
      ))}
    </ul>
  )
}

/** Warning mark on a thumbnail, with the issues as its tooltip. */
function IssueMark({ image }: { image?: ReferenceImage | null }) {
  const { t } = useTranslation()
  const issues = useImageIssues(image)
  if (!issues?.length) return null
  const text = issues.map((i) => t(`ai.prepIssues.${i}`)).join('\n')
  return (
    <span className="image-issue-mark" title={text} aria-label={text}>
      <Icon icon={CircleAlert} size={12} />
    </span>
  )
}

/**
 * Notes for the image tabs (Indicaciones): sizes and proportions the pictures cannot show, read by
 * ForMax (core/ai/notes) and sent as text to models that accept it with images (Rodin).
 */
function NotesField() {
  const { t } = useTranslation()
  const notes = useAiStore((s) => s.notes)
  const setNotes = useAiStore((s) => s.setNotes)
  return (
    <div className="ai-notes">
      <span className="option-label">{t('ai.notes.label')}</span>
      <Textarea value={notes} onChange={(e) => setNotes(e.currentTarget.value)} placeholder={t('ai.notes.placeholder')} minRows={2} autoResize maxLength={500} aria-label={t('ai.notes.label')} />
      <p className="option-note">{t('ai.notes.hint')}</p>
    </div>
  )
}

/** "References" block of the AI workspace: text, single image or multiview input. */
export function AiReferences() {
  const { t } = useTranslation()
  const { tab: chosenTab, prompt, single, views, setPrompt, setSingle, setView, batchMode, setBatchMode, variants, setVariants, images, addImages, removeImage, clearImages, studio, setStudio } = useAiStore()
  // The inputs follow the selected model: a tab it can't use is disabled and falls back.
  const provider = getProvider(useOptionsStore((s) => (s.values['ai.aiShapeModel'] as string | undefined) ?? 'hunyuan3d'))
  const tabs = supportedTabs(provider)
  const tab = effectiveTab(chosenTab, provider)
  // Multiview is always clickable: with a model that can't take several views it switches to
  // the multiview model, and the other tabs switch back (lib/ai/multiview-switch).
  const trigger = (value: AiInputTab, label: string) => {
    const switches = value === 'multiview' && !tabs.includes(value)
    const enabled = tabs.includes(value) || switches
    const title = switches ? t('ai.multiviewSwitchHint', { name: getProvider(MULTIVIEW_MODEL).name }) : enabled ? undefined : t('ai.inputUnsupported', { name: provider.name })
    return (
      <TabsTrigger value={value} size="sm" disabled={!enabled} title={title}>
        {label}
      </TabsTrigger>
    )
  }

  const batchCount = tab === 'text' && batchMode ? planBatch(prompt, variants, null, 0).length : tab === 'batch' ? images.length : 0
  const batchDrop = useImageDrop((imgs) => addImages(imgs))
  /** Several images dropped on one view: that view first, then the empty ones in order. */
  const dropOnViews = (view: ReferenceView, imgs: ReferenceImage[]) => {
    const [first, ...rest] = imgs
    if (first) setView(view, first)
    const empty = VIEWS.filter((v) => v !== view && !views[v])
    rest.slice(0, empty.length).forEach((img, i) => setView(empty[i]!, img))
  }

  return (
    <div className="ai-references">
      <Tabs value={studio} onValueChange={(v) => setStudio(v as AiStudio)}>
        <TabsList fullWidth size="sm" className="ai-studio-tabs">
          <TabsTrigger
            value="model"
            size="sm"
            // An image dragged from the gallery opens the 3D tab, so it can be dropped on a view.
            onDragEnter={(e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(GALLERY_DRAG_TYPE) && setStudio('model')}
          >
            {t('ai.studio.model')}
          </TabsTrigger>
          <TabsTrigger value="image" size="sm">
            {t('ai.studio.image')}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <AiStylePicker />
      {studio === 'image' ? (
        <AiImageStudio />
      ) : (
        <>
      <Tabs value={tab} onValueChange={(v) => selectInputTab(v as AiInputTab)}>
        <TabsList fullWidth size="sm">
          {trigger('text', t('ai.fromText'))}
          {trigger('single', t('ai.singleView'))}
          {trigger('batch', t('ai.batchTab'))}
          {trigger('multiview', t('ai.multiview'))}
        </TabsList>

        <TabsContent value="text" className="ai-tab">
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.currentTarget.value)}
            placeholder={t(batchMode ? 'ai.batchPlaceholder' : 'ai.promptPlaceholder')}
            minRows={5}
            autoResize
            showCount
            maxLength={1000}
          />
          <label className="option-row">
            <span className="option-label">{t('ai.batchMode')}</span>
            <Switch checked={batchMode} onCheckedChange={setBatchMode} aria-label={t('ai.batchMode')} />
          </label>
          {batchMode && (
            <div className="option-row">
              <span className="option-label">{t('ai.variants')}</span>
              <NumberInput className="option-number" value={variants} min={1} max={8} step={1} ariaLabel={t('ai.variants')} onCommit={setVariants} />
            </div>
          )}
          <p className="option-note">{batchMode ? t('ai.batchNote') : provider.id === 'hunyuan3d' ? t('ai.textNote') : provider.id === 'triposg' ? t('ai.textNoteSdxl') : t(provider.kind === 'remote' ? 'ai.textNoteCloud' : 'ai.textNoteDirect', { name: provider.name })}</p>
        </TabsContent>

        <TabsContent value="single" className="ai-tab">
          <DropSlot label={t('ai.dropImage')} image={single} tall onPick={() => void pickReference().then((img) => img && setSingle(img))} onClear={() => setSingle(null)} onDropImages={(imgs) => setSingle(imgs[0]!)} />
          <ImageChecks image={single} />
          <NotesField />
        </TabsContent>

        <TabsContent value="batch" className="ai-tab">
          <div className={batchDrop.dragging ? 'ai-image-batch dragover' : 'ai-image-batch'} {...batchDrop.handlers}>
            {/* Empty: the same large drop area as "One view". With images: thumbnails plus an add tile. */}
            {images.length === 0 && (
              <div className="drop-slot-wrap tall">
                <button type="button" className="drop-slot" onClick={() => void pickReferences().then((imgs) => imgs.length && addImages(imgs))}>
                  <Icon icon={ImagePlus} size={18} strokeWidth={1.5} />
                  <span>{t('ai.dropImages')}</span>
                </button>
              </div>
            )}
            <div className="ai-image-batch-grid" hidden={images.length === 0}>
              {images.map((img, i) => (
                <div key={img.previewUrl} className="drop-slot-wrap">
                  <div className="drop-slot filled" title={img.name}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                    <img src={img.previewUrl} alt={img.name} draggable={false} />
                    <span>{img.name}</span>
                  </div>
                  <button type="button" className="drop-slot-clear" aria-label={t('ai.removeImage')} onClick={() => removeImage(i)}>
                    <Icon icon={X} size={12} />
                  </button>
                </div>
              ))}
              {images.length < MAX_BATCH_IMAGES && (
                <button type="button" className="drop-slot" onClick={() => void pickReferences().then((imgs) => imgs.length && addImages(imgs))}>
                  <Icon icon={ImagePlus} size={18} strokeWidth={1.5} />
                  <span>{t('ai.addImages')}</span>
                </button>
              )}
            </div>
            {images.length > 0 && (
              <button type="button" className="link-button" onClick={clearImages}>
                {t('ai.clearImages', { count: images.length })}
              </button>
            )}
          </div>
          <p className="option-note">{t('ai.imageBatchNote', { max: MAX_BATCH_IMAGES })}</p>
          <NotesField />
        </TabsContent>

        <TabsContent value="multiview" className="ai-tab">
          <div className="drop-grid">
            {VIEWS.map((v) => (
              <DropSlot
                key={v}
                label={t(`ai.views.${v}`)}
                image={views[v]}
                onPick={() => void pickReference().then((img) => img && setView(v, img))}
                onClear={() => setView(v, null)}
                onDropImages={(imgs) => dropOnViews(v, imgs)}
              />
            ))}
          </div>
          <NotesField />
        </TabsContent>
      </Tabs>

      <AiTaskButton task="generate" className="ai-generate" onClick={() => executeCommand('ai.generate')}>
        <Icon icon={Sparkles} size={14} />
        {batchCount > 1 ? t('ai.generateBatch', { count: batchCount }) : t('ai.generate')}
      </AiTaskButton>
        </>
      )}
    </div>
  )
}
