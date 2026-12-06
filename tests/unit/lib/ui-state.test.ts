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

describe('theme setting and canvas colors', () => {
  it('defaults to dark and accepts light/system', async () => {
    expect(parseSettings({}).theme).toBe('dark')
    expect(parseSettings({ theme: 'system' }).theme).toBe('system')
    expect(parseSettings({ theme: 'neon' }).theme).toBe('dark')
    const { withAlpha } = await import('@/engine/theme/palette')
    expect(withAlpha('#8b8fff', 0.5)).toBe('rgba(139, 143, 255, 0.5)')
    expect(withAlpha('red', 0.5)).toBe('red')
  })
})

describe('agent model and effort settings', () => {
  it('defaults to the CLI defaults and rejects unknown efforts', () => {
    const s = parseSettings({ claudeModel: 'opus', claudeEffort: 'high', copilotEffort: 'ultra' })
    expect(s.claudeModel).toBe('opus')
    expect(s.claudeEffort).toBe('high')
    // Invalid or empty values get the defaults (sonnet / claude-sonnet-4.6, medium effort).
    expect(s.copilotEffort).toBe('medium')
    expect(parseSettings({}).copilotModel).toBe('claude-sonnet-4.6')
    expect(parseSettings({ claudeModel: '', claudeEffort: '' })).toMatchObject({ claudeModel: 'sonnet', claudeEffort: 'medium' })
  })
})
