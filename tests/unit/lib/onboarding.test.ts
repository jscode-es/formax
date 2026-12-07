import { describe, expect, it } from 'vitest'
import { ONBOARDING_STEPS, progressOf, shouldShowAtStart, stepAfter } from '@/help/onboarding'

describe('onboarding', () => {
  it('has five steps with unique ids', () => {
    expect(ONBOARDING_STEPS).toHaveLength(5)
    expect(new Set(ONBOARDING_STEPS.map((s) => s.id)).size).toBe(5)
  })
  it('moves between steps without leaving the list', () => {
    expect(stepAfter(0, -1)).toBe(0)
    expect(stepAfter(0, 1)).toBe(1)
    expect(stepAfter(4, 1)).toBe(4)
  })
  it('fills the progress bar step by step', () => {
    expect(progressOf(0)).toBeCloseTo(0.2)
    expect(progressOf(4)).toBe(1)
  })
  it('respects "do not show again"', () => {
    expect(shouldShowAtStart({ showOnboarding: true })).toBe(true)
    expect(shouldShowAtStart({ showOnboarding: false })).toBe(false)
  })
})
