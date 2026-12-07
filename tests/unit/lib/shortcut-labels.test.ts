import { describe, expect, it, vi } from 'vitest'

// The palette reads which commands have a handler; here every command counts as available,
// so the test checks names only. Kivora is not needed to build the entries.
vi.mock('@/lib/commands/app-commands', () => ({ canExecute: () => true, executeCommand: () => true }))
vi.mock('@kivora/nextjs', () => ({}))
vi.mock('@/lib/notify/toast', () => ({ toast: { success: () => {}, error: () => {} } }))

const { default: i18n } = await import('@/i18n')
const { KEYMAP } = await import('@/lib/keymap/keymap')
const { commandLabels } = await import('@/lib/commands/palette')
const { LANGUAGE_CODES } = await import('@shared/i18n/languages')

describe('shortcut labels', () => {
  it.each(LANGUAGE_CODES)('every shortcut has a translated name (%s)', async (lang) => {
    await i18n.changeLanguage(lang)
    const labels = commandLabels()
    const missing = [...new Set(KEYMAP.map((b) => b.command))].filter((c) => !labels.has(c))
    expect(missing).toEqual([])
  })
})
