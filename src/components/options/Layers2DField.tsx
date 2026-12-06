'use client'

import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Slider } from '@kivora/nextjs'
import { AppSelect } from '@/components/ui/AppSelect'
import type { Blend2D } from '@/geometry/raster/canvas-session'
import { addLayer2D, focusLayer2D, moveLayer2D, removeLayer2D, setLayer2D } from '@/lib/canvas2d/canvas-mode'
import { useCanvas2DStore } from '@/stores/canvas2d-store'
import { useDialogStore } from '@/stores/dialog-store'

const BLENDS: Blend2D[] = ['normal', 'multiply', 'add']

/** Layers of the open 2D canvas (Design 2D › Layers). */
export function Layers2DField() {
  const { t } = useTranslation()
  const open = useCanvas2DStore((s) => s.binding !== null)
  const layers = useCanvas2DStore((s) => s.layers)
  const activeLayer = useCanvas2DStore((s) => s.activeLayer)
  if (!open) return <p className="option-note">{t('design2d.noCanvas')}</p>

  const rename = async (id: string, name: string) => {
    const next = await useDialogStore.getState().askPrompt({ title: t('paint.rename'), initialValue: name, confirmLabel: t('paint.renameConfirm') })
    if (next?.trim()) setLayer2D(id, { name: next.trim() })
  }
  const current = layers.find((l) => l.id === activeLayer)

  return (
    <div className="options-fields paint-layers">
      <div className="paint-layers-head">
        <span className="option-label">{t('paint.layers')}</span>
        <Button size="sm" variant="outline" onClick={addLayer2D}>
          <Icon icon={Plus} size={12} /> {t('paint.addLayer')}
        </Button>
      </div>
      <ul className="paint-layer-list">
        {[...layers].reverse().map((l) => {
          const i = layers.indexOf(l)
          const focused = l.id === activeLayer
          return (
            <li key={l.id} className={focused ? 'paint-layer focused' : 'paint-layer'}>
              <button type="button" className="paint-layer-eye" aria-label={t(l.visible ? 'paint.hide' : 'paint.show')} onClick={() => setLayer2D(l.id, { visible: !l.visible })}>
                <Icon icon={l.visible ? Eye : EyeOff} size={13} />
              </button>
              <button type="button" className={focused ? 'paint-layer-name editing' : 'paint-layer-name'} title={t('paint.renameHint')} onClick={() => focusLayer2D(l.id)} onDoubleClick={() => void rename(l.id, l.name)}>
                {l.name}
              </button>
              <Button variant="ghost" size="sm" className="icon-button" aria-label={t('paint.up')} disabled={i === layers.length - 1} onClick={() => moveLayer2D(l.id, 1)}>
                <Icon icon={ArrowUp} size={12} />
              </Button>
              <Button variant="ghost" size="sm" className="icon-button" aria-label={t('paint.down')} disabled={i === 0} onClick={() => moveLayer2D(l.id, -1)}>
                <Icon icon={ArrowDown} size={12} />
              </Button>
              <Button variant="ghost" size="sm" className="icon-button" aria-label={t('paint.removeLayer')} disabled={layers.length <= 1} onClick={() => removeLayer2D(l.id)}>
                <Icon icon={Trash2} size={12} />
              </Button>
            </li>
          )
        })}
      </ul>
      {current && (
        <>
          <div className="option-stack">
            <div className="option-row compact">
              <span className="option-label">{t('paint.layerOpacity')}</span>
              <span className="option-value">{Math.round(current.opacity * 100)} %</span>
            </div>
            <Slider value={[current.opacity * 100]} min={0} max={100} step={1} aria-label={t('paint.layerOpacity')} onValueChange={(v) => setLayer2D(current.id, { opacity: (v[0] ?? 100) / 100 })} />
          </div>
          <div className="option-stack">
            <span className="option-label">{t('paint.blend')}</span>
            <AppSelect
              aria-label={t('paint.blend')}
              isSearchable={false}
              options={BLENDS.map((b) => ({ value: b, label: t(`paint.blends.${b}`) }))}
              value={{ value: current.blend, label: t(`paint.blends.${current.blend}`) }}
              onChange={(o) => o && setLayer2D(current.id, { blend: o.value as Blend2D })}
            />
          </div>
        </>
      )}
    </div>
  )
}
