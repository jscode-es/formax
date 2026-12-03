'use client'

import { useTranslation } from 'react-i18next'
import { Progress } from '@kivora/nextjs'
import { useAppStore } from '@/stores/app-store'

export function SplashScreen() {
  const { t } = useTranslation()
  const progress = useAppStore((s) => s.progress)
  const stepKey = useAppStore((s) => s.currentStepKey)
  const phase = useAppStore((s) => s.phase)
  const error = useAppStore((s) => s.error)

  return (
    <div className="splash" role="status" aria-live="polite">
      <div className="splash-content">
        <h1 className="splash-logo">ForMax</h1>
        <p className="splash-tagline">{t('app.tagline')}</p>

        <Progress className="splash-progress" size="sm" value={Math.round(progress * 100)} />

        <p className={phase === 'error' ? 'splash-step splash-error' : 'splash-step'}>
          {phase === 'error' ? `${t('boot.error')}: ${error}` : stepKey ? t(stepKey) : ' '}
        </p>
      </div>
    </div>
  )
}
