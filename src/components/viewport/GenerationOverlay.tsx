'use client'

import { Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@kivora/nextjs'
import { useAiStore } from '@/stores/ai-store'
import { useElapsed } from '@/components/ai/AiTaskButton'

/**
 * Generation status over the viewport: real stage, real percentage when the
 * provider reports one (no bar otherwise), and what the points represent.
 */
export function GenerationOverlay() {
  const { t } = useTranslation()
  const g = useAiStore((s) => s.generation)
  const elapsed = useElapsed(g?.startedAt ?? null)
  if (!g) return null
  const stage = g.stage ? t(`ai.stages.${g.stage}`) : t('ai.stages.starting')
  return (
    <div className="generation-overlay" role="status" aria-live="polite">
      <div className="generation-overlay-head">
        <Icon icon={Sparkles} size={13} />
        <span className="generation-overlay-provider">{g.provider}</span>
        <span className="generation-overlay-stage">{stage}</span>
        {g.progress != null && <span className="generation-overlay-pct">{Math.round(g.progress * 100)}%</span>}
        {elapsed && <span className="generation-overlay-pct">{elapsed}</span>}
      </div>
      {g.progress != null && (
        <div className="generation-overlay-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(g.progress * 100)}>
          <span style={{ width: `${g.progress * 100}%` }} />
        </div>
      )}
      <p className="generation-overlay-note" title={g.representation === 'visual' ? t('ai.previewVisualHint') : undefined}>
        {g.representation === 'visual' ? t('ai.previewVisual') : t('ai.previewGeometry')}
      </p>
    </div>
  )
}
