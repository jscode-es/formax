import { describe, expect, it } from 'vitest'
import { useAssistantStore } from '@/stores/assistant-store'

describe('agent proposals', () => {
  it('records whether the changes were kept or discarded', () => {
    useAssistantStore.getState().clear()
    useAssistantStore.getState().push({ from: 'proposal', sessionId: 'ag_1', agent: 'Claude Code' })
    const m = useAssistantStore.getState().messages[0]!
    expect(m.from).toBe('proposal')
    useAssistantStore.getState().resolveProposal(m.id, 'discarded')
    const after = useAssistantStore.getState().messages[0]!
    expect(after.from === 'proposal' && after.resolved).toBe('discarded')
  })
})
