import { describe, expect, it } from 'vitest'
import { parseUiState } from '@/lib/layout/ui-state-schema'
import { parseSettings } from '@/lib/settings/schema'

describe('saved interface state', () => {
  it('reads a valid file', () => {
    const s = parseUiState({ version: 1, panels: { left: false, bottom: true, right: true, assistant: true }, sidebarView: 'library', workspace: 'sculpt' })
    expect(s).toEqual({ version: 1, panels: { left: false, bottom: true, right: true, assistant: true }, sidebarView: 'library', workspace: 'sculpt' })
  })

  it('falls back field by field on invalid values', () => {
    const s = parseUiState({ version: 1, panels: { left: 'x', assistant: true }, sidebarView: 'nope', workspace: 'gone' })!
    expect(s.panels).toEqual({ left: true, bottom: true, right: true, assistant: true })
    expect(s.sidebarView).toBe('workspace')
    expect(s.workspace).toBe('ai')
  })

  it('ignores other versions and garbage', () => {
    expect(parseUiState(null)).toBeNull()
    expect(parseUiState({ version: 2 })).toBeNull()
  })
})

describe('start workspace setting', () => {
  it('defaults to reopening the last workspace and keeps explicit choices', () => {
    expect(parseSettings({}).startWorkspace).toBe('last')
    expect(parseSettings({ startWorkspace: 'sculpt' }).startWorkspace).toBe('sculpt')
    expect(parseSettings({ startWorkspace: 'bogus' }).startWorkspace).toBe('last')
  })
})
