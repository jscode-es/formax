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

  it('uses Blender keys only inside edit mode', () => {
    expect(findBinding('Ctrl+B', { workspace: 'modeling', editMode: true })?.command).toBe('modeling.bevel')
    expect(findBinding('Ctrl+B', { workspace: 'modeling', editMode: false })?.command).toBe('view.toggleLeftPanel')
    expect(findBinding('Ctrl+B', 'sculpt')?.command).toBe('view.toggleLeftPanel')
    expect(findBinding('K', { workspace: 'modeling', editMode: false })).toBeUndefined()
  })

  it('undoes sculpt strokes first while sculpting', () => {
    expect(findBinding('Ctrl+Z', { workspace: 'sculpt', editMode: false, sculptMode: true })?.command).toBe('sculpt.undo')
    expect(findBinding('Ctrl+Y', { workspace: 'sculpt', editMode: false, sculptMode: true })?.command).toBe('sculpt.redo')
    expect(findBinding('Ctrl+Z', { workspace: 'sculpt', editMode: false, sculptMode: false })?.command).toBe('edit.undo')
  })

  it('has no duplicated key in the same scope', () => {
    const seen = new Set<string>()
    for (const b of KEYMAP) {
      const k = `${b.workspace ?? '*'}:${b.when ?? ''}:${b.keys}`
      expect(seen.has(k), k).toBe(false)
      seen.add(k)
    }
  })
})
