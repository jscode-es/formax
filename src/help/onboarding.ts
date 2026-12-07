/**
 * Welcome steps shown at startup (onboarding). Pure data: texts live in i18n under
 * `onboarding.steps.<id>`; each step shows a screenshot of the app or a drawn illustration.
 */
export type OnboardingVisual = { kind: 'screenshot'; src: string } | { kind: 'illustration'; name: 'welcome' | 'help' }

export interface OnboardingStep {
  id: 'welcome' | 'ai' | 'workspaces' | 'agents' | 'help'
  visual: OnboardingVisual
}

export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  { id: 'welcome', visual: { kind: 'illustration', name: 'welcome' } },
  { id: 'ai', visual: { kind: 'screenshot', src: '/images/onboarding/ai.png' } },
  { id: 'workspaces', visual: { kind: 'screenshot', src: '/images/onboarding/workspaces.png' } },
  { id: 'agents', visual: { kind: 'screenshot', src: '/images/onboarding/agents.png' } },
  { id: 'help', visual: { kind: 'illustration', name: 'help' } },
]

/** Next step index, clamped to the list. */
export const stepAfter = (index: number, delta: number, count = ONBOARDING_STEPS.length) => Math.max(0, Math.min(count - 1, index + delta))

/** Fraction of the progress bar for a step (1/5 … 5/5). */
export const progressOf = (index: number, count = ONBOARDING_STEPS.length) => (count ? (index + 1) / count : 0)

/** Opens at startup unless the user asked not to see it again. */
export const shouldShowAtStart = (settings: { showOnboarding: boolean }) => settings.showOnboarding
