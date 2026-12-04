import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, parseSettings } from '@/lib/settings/schema'

describe('settings schema', () => {
  it('fills a missing or empty file with the defaults', () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS.language).toBe('es')
  })

  it('keeps valid values and replaces only the invalid ones', () => {
    const s = parseSettings({ language: 'en', uiScale: '300', workers: -4, accent: 'teal', unknown: 1 })
    expect(s.language).toBe('en')
    expect(s.accent).toBe('teal')
    expect(s.uiScale).toBe(DEFAULT_SETTINGS.uiScale)
    expect(s.workers).toBe(DEFAULT_SETTINGS.workers)
    expect('unknown' in s).toBe(false)
  })
})
