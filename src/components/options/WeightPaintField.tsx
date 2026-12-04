'use client'

import { useTranslation } from 'react-i18next'
import { useWeightPaintStore } from '@/stores/weight-paint-store'

/** Rigging › Weight painting: which bone the brush paints and how to change it. */
export function WeightPaintField() {
  const { t } = useTranslation()
  const active = useWeightPaintStore((s) => s.binding !== null)
  const bone = useWeightPaintStore((s) => s.boneName)
  if (!active) return <p className="option-note">{t('rig.weightPaintIdle')}</p>
  return (
    <div className="options-fields">
      <p className="option-note">{t('rig.weightPaintBone', { name: bone ?? '—' })}</p>
      <p className="option-note">{t('rig.weightPaintHint')}</p>
    </div>
  )
}
