'use client'

import { useEffect, useMemo, useState } from 'react'
import { Grid2x2, ImagePlus, Sparkles, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Input, Tabs, TabsList, TabsTrigger } from '@kivora/nextjs'
import type { FillImage } from '@/geometry/paint/paint-fill'
import { allTextures, DEFAULT_TEXTURE, deletePaintTexture, generatePaintTexture, importPaintTexture, loadPaintTextures, makeTextureSeamless, selectTexture, setPaintSource, type PaintSource } from '@/lib/paint/fills'
import { useOptionsStore } from '@/stores/options-store'
import { usePaintTextureStore } from '@/stores/paint-texture-store'
import { useAiStore } from '@/stores/ai-store'

const THUMB = 44

/** Thumbnail of a texture: tiled twice, so a pattern shows how it repeats. */
function thumbnail(img: FillImage): string {
  if (typeof document === 'undefined') return ''
  const src = document.createElement('canvas')
  src.width = img.width
  src.height = img.height
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = THUMB
  const ctx = canvas.getContext('2d')!
  const half = THUMB / 2
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) ctx.drawImage(src, x * half, y * half, half, half)
  return canvas.toDataURL()
}

/** Paint › Texture: paint with a flat colour, a repeating texture (pattern) or a stamp. */
export function PaintTextureField() {
  const { t } = useTranslation()
  const source = useOptionsStore((s) => (s.values['paint-materials.paintSource'] as PaintSource | undefined) ?? 'color')
  const active = useOptionsStore((s) => (s.values['paint-materials.paintTexture'] as string | undefined) ?? DEFAULT_TEXTURE)
  const custom = usePaintTextureStore((s) => s.textures)
  const busyAi = useAiStore((s) => s.busy !== null)
  const [prompt, setPrompt] = useState('')
  useEffect(() => {
    void loadPaintTextures()
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt when the user's textures change
  const textures = useMemo(() => allTextures(), [custom])
  const thumbs = useMemo(() => new Map(textures.map((x) => [x.id, thumbnail(x.image)])), [textures])
  const current = textures.find((x) => x.id === active)

  return (
    <div className="options-fields paint-texture-field">
      <Tabs value={source} onValueChange={(v) => setPaintSource(v as PaintSource)}>
        <TabsList fullWidth size="sm">
          {(['color', 'pattern', 'stamp'] as const).map((s) => (
            <TabsTrigger key={s} value={s} size="sm" title={t(`paint.textures.sourceHint.${s}`)}>
              {t(`paint.textures.source.${s}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {source !== 'color' && (
        <>
          <div className="brush-grid" role="listbox" aria-label={t('paint.textures.title')}>
            {textures.map((x) => (
              <button key={x.id} type="button" role="option" aria-selected={x.id === active} className={`brush-cell texture-cell${x.id === active ? ' active' : ''}`} title={x.name} onClick={() => selectTexture(x.id)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a data URL drawn here */}
                <img src={thumbs.get(x.id)} alt="" width={THUMB} height={THUMB} draggable={false} />
              </button>
            ))}
          </div>
          <div className="brush-actions">
            <span className="brush-name">{current?.name ?? ''}</span>
            {current?.custom && (
              <>
                <Button size="sm" variant="outline" onClick={() => void makeTextureSeamless(current.id)} title={t('paint.textures.seamlessHint')}>
                  <Icon icon={Grid2x2} size={12} />
                </Button>
                <Button size="sm" variant="outline" onClick={() => void deletePaintTexture(current.id)} title={t('paint.brushes.delete')}>
                  <Icon icon={Trash2} size={12} />
                </Button>
              </>
            )}
            <Button size="sm" variant="outline" onClick={() => void importPaintTexture()}>
              <Icon icon={ImagePlus} size={12} /> {t('paint.textures.import')}
            </Button>
          </div>
          <form
            className="texture-ai"
            onSubmit={(e) => {
              e.preventDefault()
              void generatePaintTexture(prompt)
            }}
          >
            <Input size="sm" value={prompt} maxLength={160} placeholder={t('paint.textures.promptPlaceholder')} onChange={(e) => setPrompt(e.currentTarget.value)} aria-label={t('paint.textures.generate')} />
            <Button type="submit" size="sm" variant="outline" disabled={busyAi || !prompt.trim()} title={t('paint.textures.generateHint')}>
              <Icon icon={Sparkles} size={12} /> {t('paint.textures.generate')}
            </Button>
          </form>
        </>
      )}
    </div>
  )
}
