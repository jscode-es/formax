'use client'

import { useEffect, useMemo } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon } from '@kivora/nextjs'
import { BUILTIN_BRUSHES, DEFAULT_BRUSH, type BrushPreset } from '@/geometry/paint/brush-presets'
import type { BrushTip } from '@/geometry/paint/brush-tips'
import { brushTip, deleteCustomBrush, importBrushTip, loadCustomBrushes, selectBrush } from '@/lib/paint/brushes'
import { useBrushStore } from '@/stores/brush-store'
import { useOptionsStore } from '@/stores/options-store'

const THUMB = 44

/** Thumbnail of a brush: its tip (or a round dab with its hardness), light on dark. */
function thumbnail(tip: BrushTip | null, hardness: number): string {
  if (typeof document === 'undefined') return ''
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = THUMB
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(THUMB, THUMB)
  for (let y = 0; y < THUMB; y++) {
    for (let x = 0; x < THUMB; x++) {
      let v: number
      if (tip) {
        const tx = Math.floor(((x + 0.5) / THUMB) * tip.size), ty = Math.floor(((y + 0.5) / THUMB) * tip.size)
        v = tip.data[ty * tip.size + tx]!
      } else {
        const d = Math.hypot(x + 0.5 - THUMB / 2, y + 0.5 - THUMB / 2) / (THUMB * 0.42)
        const h = Math.min(0.999, hardness)
        v = d >= 1 ? 0 : d <= h ? 1 : 1 - ((d - h) / (1 - h)) ** 2 * (3 - 2 * ((d - h) / (1 - h)))
      }
      const i = (y * THUMB + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 235
      img.data[i + 3] = Math.round(v * 255)
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL()
}

/** Paint › Brush: presets grid (built-in and custom), import an image tip, delete a custom one. */
export function BrushesField() {
  const { t } = useTranslation()
  const custom = useBrushStore((s) => s.custom)
  const active = useOptionsStore((s) => (s.values['paint-materials.brushPreset'] as string | undefined) ?? DEFAULT_BRUSH)
  useEffect(() => {
    void loadCustomBrushes()
  }, [])
  const brushes: BrushPreset[] = useMemo(() => [...BUILTIN_BRUSHES, ...custom], [custom])
  const thumbs = useMemo(() => new Map(brushes.map((b) => [b.id, thumbnail(brushTip(b), b.hardness)])), [brushes])
  const current = brushes.find((b) => b.id === active)
  const label = (b: BrushPreset) => b.name ?? t(`paint.brushes.names.${b.id}`)

  return (
    <div className="options-fields brushes-field">
      <span className="option-label">{t('paint.brushes.title')}</span>
      <div className="brush-grid" role="listbox" aria-label={t('paint.brushes.title')}>
        {brushes.map((b) => (
          <button
            key={b.id}
            type="button"
            role="option"
            aria-selected={b.id === active}
            className={`brush-cell${b.id === active ? ' active' : ''}`}
            title={label(b)}
            onClick={() => selectBrush(b.id)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a data URL drawn here */}
            <img src={thumbs.get(b.id)} alt="" width={THUMB} height={THUMB} draggable={false} />
          </button>
        ))}
      </div>
      <div className="brush-actions">
        <span className="brush-name">{current ? label(current) : ''}</span>
        {current?.custom && (
          <Button size="sm" variant="outline" onClick={() => void deleteCustomBrush(current.id)} title={t('paint.brushes.delete')}>
            <Icon icon={Trash2} size={12} />
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => void importBrushTip()}>
          <Icon icon={ImagePlus} size={12} /> {t('paint.brushes.import')}
        </Button>
      </div>
    </div>
  )
}
