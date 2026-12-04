import { describe, expect, it } from 'vitest'
import { bindingId, comboFromEvent, effectiveKeymap, findBinding, isModifierOnly, keyConflicts, KEYMAP } from '@/lib/keymap/keymap'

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

  it('applies user overrides and disabled bindings', () => {
    const undo = KEYMAP.find((b) => b.command === 'edit.undo' && !b.workspace)!
    const map = effectiveKeymap({ [bindingId(undo)]: 'Ctrl+U' })
    const active = map.filter((b) => !b.disabled)
    expect(findBinding('Ctrl+U', 'modeling', active)?.command).toBe('edit.undo')
    expect(findBinding('Ctrl+Z', 'modeling', active)).toBeUndefined()
    const off = effectiveKeymap({ [bindingId(undo)]: '' })
    expect(off.find((b) => b.id === bindingId(undo))!.disabled).toBe(true)
    expect(findBinding('Ctrl+Z', 'modeling', off.filter((b) => !b.disabled))).toBeUndefined()
  })

  it('reports conflicts only in overlapping scopes', () => {
    const map = effectiveKeymap({})
    const save = map.find((b) => b.command === 'project.save')!
    expect(keyConflicts(map, save, 'Ctrl+Z').map((b) => b.command)).toContain('edit.undo')
    const move = map.find((b) => b.command === 'modeling.tool.move')!
    // A modeling tool key does not clash with a binding that only exists in another workspace.
    const otherWs = map.find((b) => b.workspace && b.workspace !== 'modeling' && !b.when)
    if (otherWs) expect(keyConflicts(map, move, otherWs.keys).some((b) => b.id === otherWs.id)).toBe(false)
  })

  it('ignores modifier-only combos while recording', () => {
    expect(isModifierOnly('Ctrl+Control')).toBe(true)
    expect(isModifierOnly('Shift')).toBe(true)
    expect(isModifierOnly('Ctrl+K')).toBe(false)
  })
})
