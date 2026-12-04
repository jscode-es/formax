import { describe, expect, it } from 'vitest'
import { MAX_SAVED_HISTORY, MAX_SAVED_MESSAGES, parseConversation, serializeConversation } from '@/lib/assistant/conversation-schema'
import type { AssistantMessage } from '@/stores/assistant-store'

const messages: AssistantMessage[] = [
  { id: 1, from: 'user', text: 'hola' },
  { id: 2, from: 'tool', name: 'list_scene' },
  { id: 3, from: 'agent', agent: 'Qwen', text: '**Hecho**' },
  { id: 4, from: 'assistant', textKey: 'assistant.r.empty', actions: [{ command: 'add.cube', labelKey: 'x' }] },
  { id: 5, from: 'status', textKey: 'assistant.agent.doneChanged', tone: 'ok' },
]

describe('assistant conversation persistence', () => {
  it('round-trips messages, engine and model memory', () => {
    const text = serializeConversation({ messages, engine: 'claude', llmHistory: [{ role: 'user', content: 'hola' }, { role: 'assistant', content: 'buenas' }] })
    const back = parseConversation(JSON.parse(text))
    expect(back).not.toBeNull()
    expect(back!.engine).toBe('claude')
    expect(back!.messages).toEqual(messages)
    expect(back!.llmHistory).toEqual([{ role: 'user', content: 'hola' }, { role: 'assistant', content: 'buenas' }])
  })

  it('drops tool-call and tool entries from the model memory', () => {
    const text = serializeConversation({
      messages: [],
      engine: 'local',
      llmHistory: [
        { role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'x', arguments: '{}' } }] },
        { role: 'tool', content: 'out', tool_call_id: 'a' },
        { role: 'user', content: 'ok' },
      ],
    })
    expect(parseConversation(JSON.parse(text))!.llmHistory).toEqual([{ role: 'user', content: 'ok' }])
  })

  it('ignores invalid, duplicated and transient entries without failing', () => {
    const back = parseConversation({
      version: 1,
      engine: 'nope',
      messages: [{ id: 1, from: 'user', text: 'a' }, { id: 1, from: 'user', text: 'dup' }, { from: 'user', text: 'no id' }, { id: 2, from: 'alien' }, { id: 3, from: 'status', textKey: 'assistant.agent.thinking' }],
      llmHistory: [{ role: 'system', content: 'x' }, 'junk'],
    })
    expect(back!.engine).toBe('local')
    expect(back!.messages).toEqual([{ id: 1, from: 'user', text: 'a' }])
    expect(back!.llmHistory).toEqual([])
  })

  it('rejects other versions and non-objects', () => {
    expect(parseConversation(null)).toBeNull()
    expect(parseConversation('x')).toBeNull()
    expect(parseConversation({ version: 99, messages: [] })).toBeNull()
  })

  it('caps the saved size', () => {
    const many: AssistantMessage[] = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, from: 'user', text: String(i) }))
    const history = Array.from({ length: 40 }, (_, i) => ({ role: 'user' as const, content: String(i) }))
    const back = parseConversation(JSON.parse(serializeConversation({ messages: many, engine: 'local', llmHistory: history })))!
    expect(back.messages).toHaveLength(MAX_SAVED_MESSAGES)
    expect(back.messages[0]!.id).toBe(101)
    expect(back.llmHistory).toHaveLength(MAX_SAVED_HISTORY)
  })
})
