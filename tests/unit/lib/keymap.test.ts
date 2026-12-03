import { describe, expect, it } from 'vitest'
import { comboFromEvent, findBinding, KEYMAP } from '@/lib/keymap/keymap'

const ev = (key: string, opts: Partial<KeyboardEvent> = {}) =>
  ({ key, code: opts.code ?? `Key${key.toUpperCase()}`, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...opts }) as KeyboardEvent

describe('keymap', () => {
  it('normalises events', () => {
    expect(comboFromEvent(ev('z', { ctrlKey: true }))).toBe('Ctrl+Z')
    expect(comboFromEvent(ev('Z', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+Z')
    expect(comboFromEvent(ev('7', { code: 'Numpad7' }))).toBe('Num7')
    expect(comboFromEvent(ev('Delete', { code: 'Delete' }))).toBe('Delete')
  })

  it('prefers workspace bindings and falls back to global ones', () => {
    expect(findBinding('G', 'modeling')?.command).toBe('modeling.tool.move')
    expect(findBinding('G', 'sculpt')).toBeUndefined()
    expect(findBinding('Ctrl+Z', 'sculpt')?.command).toBe('edit.undo')
  })

  it('has no duplicated key in the same scope', () => {
    const seen = new Set<string>()
    for (const b of KEYMAP) {
      const k = `${b.workspace ?? '*'}:${b.keys}`
      expect(seen.has(k), k).toBe(false)
      seen.add(k)
    }
  })
})
