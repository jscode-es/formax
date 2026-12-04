'use client'

import { useTranslation } from 'react-i18next'
import { Button, Switch } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { useCompareStore } from '@/stores/compare-store'
import { useDocumentStore } from '@/stores/document-store'

/** Retopology › Compare: deviation of the optimized mesh from the original (B10.4). */
export function CompareField() {
  const { t, i18n } = useTranslation()
  const entry = useCompareStore((s) => s.entry)
  const show = useCompareStore((s) => s.showHeatmap)
  const current = useDocumentStore((s) => {
    const n = entry ? s.history.present.scene.nodes[entry.nodeId] : undefined
    return n?.kind === 'mesh' ? s.history.present.scene.meshes[n.meshId] : undefined
  })
  const unit = (m: number) => (m >= 1 ? `${m.toLocaleString(i18n.language, { maximumFractionDigits: 3 })} m` : `${(m * 1000).toLocaleString(i18n.language, { maximumFractionDigits: 2 })} mm`)
  const pct = (m: number) => `${((m / (entry?.stats.size || 1)) * 100).toLocaleString(i18n.language, { maximumFractionDigits: 2 })} %`
  return (
    <div className="options-fields">
      <p className="option-note">{t('compare.hint')}</p>
      <Button size="sm" variant="outline" onClick={() => executeCommand('retopology.compare')}>
        {t('compare.run')}
      </Button>
      {entry && (
        <>
          <p className="option-note">{t('compare.against', { name: entry.referenceName })}{current !== entry.mesh ? ` · ${t('compare.stale')}` : ''}</p>
          <dl className="mesh-report-grid">
            <dt>{t('compare.hausdorff')}</dt>
            <dd>{unit(entry.stats.hausdorff)} ({pct(entry.stats.hausdorff)})</dd>
            <dt>{t('compare.mean')}</dt>
            <dd>{unit(entry.stats.mean)}</dd>
            <dt>{t('compare.p95')}</dt>
            <dd>{unit(entry.stats.p95)}</dd>
          </dl>
          <label className="option-row">
            <span className="option-label">{t('compare.showHeatmap')}</span>
            <Switch checked={show} onCheckedChange={(v: boolean) => useCompareStore.setState({ showHeatmap: v })} aria-label={t('compare.showHeatmap')} />
          </label>
        </>
      )}
    </div>
  )
}
