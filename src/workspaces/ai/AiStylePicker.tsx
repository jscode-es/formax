'use client'

import { useState } from 'react'
import { Eye, FileText, ImagePlus, Pencil, Plus, Trash2, Wand2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon, Input, Slider, Switch, Tabs, TabsList, TabsTrigger, Textarea } from '@kivora/nextjs'
import { Markdown } from '@/components/ui/Markdown'
import { AppSelect } from '@/components/ui/AppSelect'
import { IconButton } from '@/components/ui/IconButton'
import { NumberInput } from '@/components/ui/NumberInput'
import { setAiStyle } from '@/core/commands/scene-commands'
import { createStyle, DEFAULT_STYLE_STRENGTH, guideToPrompt, MAX_GUIDE_CHARS, STYLE_IMAGE_SIDE, type AiStyle } from '@/core/ai/style'
import { MODEL_NAMES } from '@shared/ai/model-names'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import { useDocumentStore } from '@/stores/document-store'
import { useLibraryStore } from '@/stores/library-store'

/** A picked image as a small data URL (longest side STYLE_IMAGE_SIDE, JPEG: only its look matters). */
async function styleImageUrl(data: Uint8Array): Promise<string> {
  const bitmap = await createImageBitmap(new Blob([data.slice()]))
  const s = Math.min(1, STYLE_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * s))
  const h = Math.max(1, Math.round(bitmap.height * s))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff' // transparent areas read as white, like the drawn references
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.9)
}

const newStyleId = () => `style-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

/** Editor of one style: what every piece generated with it shares (B6.7). */
function StyleDialog({ draft, onClose }: { draft: AiStyle | null; onClose: () => void }) {
  const { t } = useTranslation()
  const [style, setStyle] = useState<AiStyle | null>(draft)
  const [prevDraft, setPrevDraft] = useState(draft)
  // A different draft (new / other style) resets the form.
  // The guide opens rendered when it has text, in the editor when it is empty.
  const [guideView, setGuideView] = useState<'preview' | 'edit'>(draft?.guide?.trim() ? 'preview' : 'edit')
  if (draft !== prevDraft) {
    setPrevDraft(draft)
    setStyle(draft)
    setGuideView(draft?.guide?.trim() ? 'preview' : 'edit')
  }
  const patch = (p: Partial<AiStyle>) => setStyle((s) => (s ? { ...s, ...p } : s))
  /** Style guide from a .md / .txt file; fills the short style text too when it is empty. */
  const loadGuide = async () => {
    const api = window.formax
    if (!api || !style) return
    const [file] = await api.fs.showOpenDialog({ title: t('ai.style.loadGuide'), multiple: false, filters: [{ name: t('ai.style.textFiles'), extensions: ['md', 'markdown', 'txt'] }] })
    if (!file) return
    try {
      const text = new TextDecoder().decode(await api.fs.readFile(file)).slice(0, MAX_GUIDE_CHARS)
      patch({ guide: text, ...(style.prompt.trim() ? {} : { prompt: guideToPrompt(text) }) })
      setGuideView('preview')
      toast.success(t('ai.style.guideLoaded', { name: file.split(/[\\/]/).pop() ?? file }))
    } catch (err) {
      console.error(err)
      toast.error(t('ai.style.guideFailed'))
    }
  }
  /** Style image (phase 3): its look, not its content, goes into every drawn image. */
  const loadImage = async () => {
    const api = window.formax
    if (!api || !style) return
    const [file] = await api.fs.showOpenDialog({ title: t('ai.style.image'), multiple: false, filters: [{ name: t('ai.style.imageFiles'), extensions: ['png', 'jpg', 'jpeg', 'webp'] }] })
    if (!file) return
    try {
      patch({ styleImage: await styleImageUrl(await api.fs.readFile(file)) })
    } catch (err) {
      console.error(err)
      toast.error(t('ai.style.imageFailed'))
    }
  }
  const save = () => {
    if (!style) return
    const named = { ...style, name: style.name.trim() || t('ai.style.untitled') }
    useLibraryStore.getState().saveStyle(named)
    useDocumentStore.getState().execute(setAiStyle(named.id)) // the style just edited becomes the active one
    onClose()
  }

  return (
    <Dialog open={!!draft} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="style-dialog">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <DialogHeader>
            <DialogTitle>{t(draft && useLibraryStore.getState().styles.some((s) => s.id === draft.id) ? 'ai.style.editTitle' : 'ai.style.newTitle')}</DialogTitle>
            <DialogDescription>{t('ai.style.description')}</DialogDescription>
          </DialogHeader>
          {style && (
            <div className="style-form">
              <div className="style-form-col">
                <label className="option-stack">
                  <span className="option-label">{t('ai.style.name')}</span>
                  <Input size="sm" value={style.name} maxLength={60} placeholder={t('ai.style.namePlaceholder')} onChange={(e) => patch({ name: e.currentTarget.value })} autoFocus />
                </label>
                <label className="option-stack">
                  <span className="option-label">{t('ai.style.prompt')}</span>
                  <Textarea value={style.prompt} minRows={3} autoResize maxLength={300} placeholder={t('ai.style.promptPlaceholder')} onChange={(e) => patch({ prompt: e.currentTarget.value })} />
                </label>
                <label className="option-stack">
                  <span className="option-label">{t('ai.style.negative')}</span>
                  <Textarea value={style.negative} minRows={2} autoResize maxLength={300} placeholder={t('ai.style.negativePlaceholder')} onChange={(e) => patch({ negative: e.currentTarget.value })} />
                </label>
                <div className="option-row">
                  <span className="option-label">{t('ai.style.fixedSeed')}</span>
                  <Switch checked={style.seedMode === 'fixed'} onCheckedChange={(on) => patch({ seedMode: on ? 'fixed' : 'vary' })} aria-label={t('ai.style.fixedSeed')} />
                </div>
                <div className="option-row">
                  <span className="option-label">{t('ai.style.seed')}</span>
                  <NumberInput className="option-number" value={style.seed} min={0} max={2_147_483_647} step={1} ariaLabel={t('ai.style.seed')} onCommit={(v) => patch({ seed: Math.max(0, Math.round(v)) })} />
                </div>
                <div className="option-row">
                  <span className="option-label">{t('ai.style.useHeight')}</span>
                  <Switch checked={style.height !== null} onCheckedChange={(on) => patch({ height: on ? 1 : null })} aria-label={t('ai.style.useHeight')} />
                </div>
                {style.height !== null && (
                  <div className="option-row">
                    <span className="option-label">{t('ai.style.height')}</span>
                    <NumberInput className="option-number" value={style.height} min={0.01} max={1000} step={0.1} unit="m" ariaLabel={t('ai.style.height')} onCommit={(v) => patch({ height: Math.max(0.01, v) })} />
                  </div>
                )}
                <div className="option-stack style-image">
                  <span className="option-label">{t('ai.style.image')}</span>
                  <div className="style-image-row">
                    {style.styleImage ? (
                      // eslint-disable-next-line @next/next/no-img-element -- a data URL, nothing to optimise
                      <img className="style-image-thumb" src={style.styleImage} alt={t('ai.style.image')} />
                    ) : (
                      <div className="style-image-thumb style-image-empty" aria-hidden>
                        <Icon icon={ImagePlus} size={18} />
                      </div>
                    )}
                    <div className="style-image-actions">
                      <Button type="button" variant="outline" size="sm" onClick={() => void loadImage()}>
                        <Icon icon={ImagePlus} size={12} /> {t(style.styleImage ? 'ai.style.imageChange' : 'ai.style.imagePick')}
                      </Button>
                      {style.styleImage && (
                        <Button type="button" variant="ghost" size="sm" onClick={() => patch({ styleImage: undefined })}>
                          <Icon icon={X} size={12} /> {t('ai.style.imageRemove')}
                        </Button>
                      )}
                    </div>
                  </div>
                  {style.styleImage && (
                    <div className="option-stack">
                      <div className="option-row">
                        <span className="option-label">{t('ai.style.imageStrength')}</span>
                        <span className="option-value">{Math.round((style.styleStrength ?? DEFAULT_STYLE_STRENGTH) * 100)}%</span>
                      </div>
                      <Slider
                        value={[style.styleStrength ?? DEFAULT_STYLE_STRENGTH]}
                        min={0.1}
                        max={1}
                        step={0.05}
                        aria-label={t('ai.style.imageStrength')}
                        onValueChange={(v) => patch({ styleStrength: v[0] ?? DEFAULT_STYLE_STRENGTH })}
                      />
                    </div>
                  )}
                  <p className="option-note">{t('ai.style.imageNote', { lite: MODEL_NAMES['sdxl-image'].alias })}</p>
                </div>
                <p className="option-note">{t('ai.style.note')}</p>
              </div>
              <div className="style-form-col">
                <div className="option-stack style-guide">
                  <div className="style-guide-head">
                    <span className="option-label">{t('ai.style.guide')}</span>
                    <Button type="button" size="sm" variant="outline" onClick={() => void loadGuide()}>
                      <Icon icon={FileText} size={12} /> {t('ai.style.loadGuide')}
                    </Button>
                    {style.guide?.trim() && (
                      <Button type="button" size="sm" variant="outline" title={t('ai.style.fromGuideHint')} onClick={() => patch({ prompt: guideToPrompt(style.guide ?? '') })}>
                        <Icon icon={Wand2} size={12} /> {t('ai.style.fromGuide')}
                      </Button>
                    )}
                  </div>
                  <Tabs value={guideView} onValueChange={(v) => setGuideView(v as 'preview' | 'edit')}>
                    <TabsList size="sm" className="style-guide-tabs">
                      <TabsTrigger value="preview" size="sm" disabled={!style.guide?.trim()}>
                        <Icon icon={Eye} size={12} /> {t('ai.style.guidePreview')}
                      </TabsTrigger>
                      <TabsTrigger value="edit" size="sm">
                        <Icon icon={Pencil} size={12} /> {t('ai.style.guideEdit')}
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                  {guideView === 'preview' && style.guide?.trim() ? (
                    <div className="style-guide-preview" onDoubleClick={() => setGuideView('edit')} title={t('ai.style.guideEditHint')}>
                      <Markdown text={style.guide} />
                    </div>
                  ) : (
                    <Textarea value={style.guide ?? ''} minRows={14} maxRows={26} autoResize showCount maxLength={MAX_GUIDE_CHARS} placeholder={t('ai.style.guidePlaceholder')} aria-label={t('ai.style.guide')} onChange={(e) => patch({ guide: e.currentTarget.value })} />
                  )}
                  <p className="option-note">{t('ai.style.guideNote')}</p>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="sm">
              {t('ai.style.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Project style selector of the AI panel: none, or a style from the library (B6.7). */
export function AiStylePicker() {
  const { t } = useTranslation()
  const styles = useLibraryStore((s) => s.styles)
  const activeId = useDocumentStore((s) => s.history.present.scene.aiStyleId ?? null)
  const active = styles.find((s) => s.id === activeId) ?? null
  const [draft, setDraft] = useState<AiStyle | null>(null)

  const options = [{ value: '', label: t('ai.noStyle') }, ...styles.map((s) => ({ value: s.id, label: s.name }))]
  const remove = async () => {
    if (!active) return
    const ok = await useDialogStore.getState().askConfirm({
      title: t('ai.style.deleteTitle', { name: active.name }),
      description: t('ai.style.deleteDescription'),
      confirmLabel: t('ai.style.delete'),
      danger: true,
    })
    if (!ok) return
    useDocumentStore.getState().execute(setAiStyle(null))
    useLibraryStore.getState().deleteStyle(active.id)
  }

  return (
    <div className="ai-style">
      <span className="option-label">{t('ai.style.label')}</span>
      <div className="ai-style-row">
        <AppSelect
          aria-label={t('ai.style.label')}
          isSearchable={false}
          options={options}
          value={options.find((o) => o.value === (active?.id ?? '')) ?? options[0]!}
          onChange={(o) => o && useDocumentStore.getState().execute(setAiStyle(o.value || null))}
          menuPlacement="auto"
        />
        <IconButton icon={Plus} label={t('ai.style.new')} onClick={() => setDraft(createStyle(newStyleId(), '', new Date().toISOString()))} />
        <IconButton icon={Pencil} label={t('ai.style.edit')} disabled={!active} onClick={() => active && setDraft(active)} />
        <IconButton icon={Trash2} label={t('ai.style.delete')} disabled={!active} onClick={() => void remove()} />
      </div>
      {active?.prompt && <p className="option-note ai-style-summary">{active.prompt}</p>}
      <StyleDialog draft={draft} onClose={() => setDraft(null)} />
    </div>
  )
}
