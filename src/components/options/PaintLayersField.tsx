'use client'

import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, SquareDashed, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Slider } from '@kivora/nextjs'
import { AppSelect } from '@/components/ui/AppSelect'
import { BASE_LAYER, type BlendMode } from '@/geometry/paint/layer-stack'
import { addPaintLayer, addPaintMask, focusPaint, movePaintLayer, removePaintLayer, removePaintMask, setPaintLayer } from '@/lib/paint/paint-mode'
import { useDialogStore } from '@/stores/dialog-store'
import { usePaintStore } from '@/stores/paint-store'

const BLENDS: BlendMode[] = ['normal', 'multiply', 'add']

/** Paint layers of the channel being painted (Paint & materials › Layers). */
export function PaintLayersField() {
  const { t } = useTranslation()
  const painting = usePaintStore((s) => s.binding !== null)
  const loading = usePaintStore((s) => s.loading)
  const layers = usePaintStore((s) => s.layers)
  const focus = usePaintStore((s) => s.focus)

  if (!painting) return <p className="option-note">{t(loading ? 'paint.loading' : 'paint.layersIdle')}</p>

  const rename = async (id: string, name: string) => {
    const next = await useDialogStore.getState().askPrompt({ title: t('paint.rename'), initialValue: name, confirmLabel: t('paint.renameConfirm') })
    if (next?.trim()) setPaintLayer(id, { name: next.trim() })
  }
  const active = layers.find((l) => l.id === focus.layer)
  const top = [...layers].reverse()

  return (
    <div className="options-fields paint-layers">
      <div className="paint-layers-head">
        <span className="option-label">{t('paint.layers')}</span>
        <Button size="sm" variant="outline" onClick={addPaintLayer}>
          <Icon icon={Plus} size={12} /> {t('paint.addLayer')}
        </Button>
      </div>
      <ul className="paint-layer-list">
        {top.map((l) => {
          const index = layers.indexOf(l)
          const focused = focus.layer === l.id
          return (
            <li key={l.id} className={focused ? 'paint-layer focused' : 'paint-layer'}>
              <button type="button" className="paint-layer-eye" aria-label={t(l.visible ? 'paint.hide' : 'paint.show')} onClick={() => setPaintLayer(l.id, { visible: !l.visible })}>
                <Icon icon={l.visible ? Eye : EyeOff} size={13} />
              </button>
              <button
                type="button"
                className={focused && focus.target === 'content' ? 'paint-layer-name editing' : 'paint-layer-name'}
                title={t('paint.renameHint')}
                onClick={() => focusPaint({ layer: l.id, target: 'content' })}
                onDoubleClick={() => void rename(l.id, l.name)}
              >
                {l.name}
              </button>
              {l.hasMask ? (
                <span className={focused && focus.target === 'mask' ? 'paint-mask-chip editing' : 'paint-mask-chip'}>
                  <button type="button" onClick={() => focusPaint({ layer: l.id, target: 'mask' })}>{t('paint.mask')}</button>
                  <button type="button" aria-label={t('paint.removeMask')} onClick={() => removePaintMask(l.id)}>
                    <Icon icon={X} size={10} />
                  </button>
                </span>
              ) : (
                <Button variant="ghost" size="sm" className="icon-button" aria-label={t('paint.addMask')} title={t('paint.addMask')} onClick={() => addPaintMask(l.id)}>
                  <Icon icon={SquareDashed} size={12} />
                </Button>
              )}
              <Button variant="ghost" size="sm" className="icon-button" aria-label={t('paint.up')} disabled={index === layers.length - 1} onClick={() => movePaintLayer(l.id, 1)}>
                <Icon icon={ArrowUp} size={12} />
              </Button>
              <Button variant="ghost" size="sm" className="icon-button" aria-label={t('paint.down')} disabled={index === 0} onClick={() => movePaintLayer(l.id, -1)}>
                <Icon icon={ArrowDown} size={12} />
              </Button>
              <Button variant="ghost" size="sm" className="icon-button" aria-label={t('paint.removeLayer')} onClick={() => removePaintLayer(l.id)}>
                <Icon icon={Trash2} size={12} />
              </Button>
            </li>
          )
        })}
        <li className={focus.layer === BASE_LAYER ? 'paint-layer focused' : 'paint-layer'}>
          <span className="paint-layer-eye" />
          <button type="button" className={focus.layer === BASE_LAYER ? 'paint-layer-name editing' : 'paint-layer-name'} onClick={() => focusPaint({ layer: BASE_LAYER, target: 'content' })}>
            {t('paint.base')}
          </button>
        </li>
      </ul>

      {active && (
        <>
          <div className="option-stack">
            <div className="option-row compact">
              <span className="option-label">{t('paint.layerOpacity')}</span>
              <span className="option-value">{Math.round(active.opacity * 100)} %</span>
            </div>
            <Slider value={[active.opacity * 100]} min={0} max={100} step={1} aria-label={t('paint.layerOpacity')} onValueChange={(v) => setPaintLayer(active.id, { opacity: (v[0] ?? 100) / 100 })} />
          </div>
          <div className="option-stack">
            <span className="option-label">{t('paint.blend')}</span>
            <AppSelect
              aria-label={t('paint.blend')}
              isSearchable={false}
              options={BLENDS.map((b) => ({ value: b, label: t(`paint.blends.${b}`) }))}
              value={{ value: active.blend, label: t(`paint.blends.${active.blend}`) }}
              onChange={(o) => o && setPaintLayer(active.id, { blend: o.value as BlendMode })}
            />
          </div>
        </>
      )}
      {focus.target === 'mask' && <p className="option-note">{t('paint.maskHint')}</p>}
    </div>
  )
}
