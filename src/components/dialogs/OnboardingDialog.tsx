'use client'

import { BookOpen, ChevronLeft, ChevronRight, Command, Keyboard, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogTitle } from '@kivora/nextjs'
import { ONBOARDING_STEPS, progressOf, shouldShowAtStart, stepAfter, type OnboardingVisual } from '@/help/onboarding'
import { useAppStore } from '@/stores/app-store'
import { useDialogStore } from '@/stores/dialog-store'
import { useSettingsStore } from '@/stores/settings-store'

/** Opened at most once per session at startup (Help › Welcome opens it any time). */
let shownAtStart = false

/** Welcome steps at startup, with "do not show again" (Help › Welcome). */
export function OnboardingDialog() {
  const open = useDialogStore((s) => s.help === 'onboarding')
  const openHelp = useDialogStore((s) => s.openHelp)
  const ready = useAppStore((s) => s.phase === 'ready')
  const loaded = useSettingsStore((s) => s.loaded)

  useEffect(() => {
    if (!ready || !loaded || shownAtStart) return
    shownAtStart = true
    const state = useDialogStore.getState()
    if (shouldShowAtStart(useSettingsStore.getState().values) && !state.help) state.openHelp('onboarding')
  }, [ready, loaded])

  return (
    <Dialog open={open} onOpenChange={(next) => !next && openHelp(null)}>
      <DialogContent className="onboarding-dialog">
        {/* Mounted on each opening: it starts at the first step. */}
        <OnboardingContent onClose={() => openHelp(null)} />
      </DialogContent>
    </Dialog>
  )
}

function OnboardingContent({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const show = useSettingsStore((s) => s.values.showOnboarding)
  const step = ONBOARDING_STEPS[index]!
  const last = index === ONBOARDING_STEPS.length - 1
  const go = (delta: number) => setIndex((i) => stepAfter(i, delta))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(1)
      else if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="onboarding">
      <section className="onboarding-text">
        <div className="onboarding-brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- static export, no image optimisation */}
          <img src="/images/formax-icon.png" alt="" width={28} height={28} />
          <span>ForMax</span>
        </div>
        <DialogTitle className="onboarding-title">{t(`onboarding.steps.${step.id}.title`)}</DialogTitle>
        <p className="onboarding-lead">{t(`onboarding.steps.${step.id}.lead`)}</p>
        <DialogDescription className="onboarding-body">{t(`onboarding.steps.${step.id}.body`)}</DialogDescription>

        <div className="onboarding-footer">
          <div className="onboarding-progress">
            <div className="onboarding-bar" role="progressbar" aria-valuemin={1} aria-valuemax={ONBOARDING_STEPS.length} aria-valuenow={index + 1}>
              <span style={{ width: `${progressOf(index) * 100}%` }} />
            </div>
            <span className="onboarding-count">
              {index + 1}/{ONBOARDING_STEPS.length}
            </span>
          </div>
          <div className="onboarding-nav">
            <button type="button" className="onboarding-arrow" onClick={() => go(-1)} disabled={index === 0} aria-label={t('onboarding.previous')}>
              <ChevronLeft size={18} />
            </button>
            {last ? (
              <Button onClick={onClose}>{t('onboarding.start')}</Button>
            ) : (
              <button type="button" className="onboarding-arrow primary" onClick={() => go(1)} aria-label={t('onboarding.next')}>
                <ChevronRight size={18} />
              </button>
            )}
          </div>
        </div>
        <label className="onboarding-dont-show">
          <Checkbox checked={!show} onCheckedChange={(v) => useSettingsStore.getState().set('showOnboarding', v !== true)} />
          <span>{t('onboarding.dontShowAgain')}</span>
        </label>
      </section>

      <section className="onboarding-visual" aria-hidden>
        <Visual key={step.id} visual={step.visual} />
      </section>
    </div>
  )
}

function Visual({ visual }: { visual: OnboardingVisual }) {
  const [failed, setFailed] = useState(false)
  if (visual.kind === 'screenshot' && !failed) {
    // eslint-disable-next-line @next/next/no-img-element -- static export, no image optimisation
    return <img className="onboarding-shot" src={visual.src} alt="" onError={() => setFailed(true)} />
  }
  return visual.kind === 'illustration' && visual.name === 'help' ? <HelpIllustration /> : <WelcomeIllustration />
}

/** Drawn with the theme colours, so it never goes out of date. */
function WelcomeIllustration() {
  return (
    <div className="onboarding-illustration">
      <svg viewBox="0 0 240 200" className="onboarding-cube">
        <g fill="none" strokeWidth="2" strokeLinejoin="round">
          <path d="M120 30 L190 70 L120 110 L50 70 Z" className="face top" />
          <path d="M50 70 L120 110 L120 180 L50 140 Z" className="face left" />
          <path d="M190 70 L120 110 L120 180 L190 140 Z" className="face right" />
        </g>
        {[[40, 40], [205, 45], [210, 150], [30, 160], [120, 15]].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i % 2 ? 3 : 4.5} className="spark" />
        ))}
      </svg>
      <div className="onboarding-chip">
        <Sparkles size={14} /> AI · 2D · 3D
      </div>
    </div>
  )
}

function HelpIllustration() {
  return (
    <div className="onboarding-illustration onboarding-keys">
      <div className="onboarding-key">
        <BookOpen size={18} />
        <kbd>F1</kbd>
      </div>
      <div className="onboarding-key">
        <Command size={18} />
        <kbd>Ctrl</kbd>
        <kbd>Shift</kbd>
        <kbd>P</kbd>
      </div>
      <div className="onboarding-key">
        <Keyboard size={18} />
        <kbd>Ctrl</kbd>
        <kbd>,</kbd>
      </div>
    </div>
  )
}
