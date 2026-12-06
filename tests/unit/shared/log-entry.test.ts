import { describe, expect, it } from 'vitest'
import {
  admitEntry, clampLimit, formatEntry, makeEntry, MAX_MESSAGE, parseLogLine, redact, sessionFileName, sessionsToPrune, sessionStart, toEntry,
} from '@shared/logging/log-entry'

describe('activity log entries', () => {
  it('hides API keys, tokens, passwords and authorization headers', () => {
    expect(redact('Authorization: Bearer abc.def-ghi_123456')).toBe('Authorization: ***')
    expect(redact('calling with bearer abcdefghijklmnop')).toBe('calling with Bearer ***')
    expect(redact('key sk-ant-api03-ABCDEFGHIJKLMNOPQRST and tsk_abcdefghijklmnop')).toBe('key *** and ***')
    expect(redact('{"api_key": "secret-value", "name": "chest"}')).toBe('{"api_key": ***, "name": "chest"}')
    expect(redact('url?token=xyz123&size=2')).toBe('url?token=***&size=2')
    expect(redact('password=hunter2')).toBe('password=***')
    expect(redact('ghp_' + 'a'.repeat(36))).toBe('***')
    // Ordinary text and hashes are left alone.
    expect(redact('Generated chest in 54 s (sha256 abcdef0123456789)')).toBe('Generated chest in 54 s (sha256 abcdef0123456789)')
  })

  it('builds clean entries and rejects foreign input', () => {
    const e = makeEntry('info', 'ai', 'x'.repeat(MAX_MESSAGE + 10), 'token=abc', 5)
    expect(e.message.length).toBe(MAX_MESSAGE + 1)
    expect(e.detail).toBe('token=***')
    expect(toEntry({ t: 1, level: 'info', source: 'ui', message: 'ok' })).toMatchObject({ message: 'ok' })
    expect(toEntry({ t: 1, level: 'fatal', source: 'ui', message: 'ok' })).toBeNull()
    expect(toEntry({ t: 1, level: 'info', source: 'disk', message: 'ok' })).toBeNull()
    expect(parseLogLine('not json')).toBeNull()
    expect(parseLogLine(JSON.stringify({ t: 2, level: 'warn', source: 'job', message: 'slow' }))?.level).toBe('warn')
  })

  it('formats lines for copying', () => {
    const t = new Date(2026, 11, 6, 1, 2, 3, 45).getTime()
    expect(formatEntry({ t, level: 'warn', source: 'ai', message: 'hi', detail: 'a\nb' })).toBe('01:02:03.045  WARN   ai       hi\n    a\n    b')
  })

  it('names sessions by start time and keeps only the newest ones', () => {
    const name = sessionFileName(new Date(2026, 11, 6, 1, 48, 12), 42)
    expect(name).toBe('session-20261206-014812-42.jsonl')
    expect(sessionStart(name)).toBe(new Date(2026, 11, 6, 1, 48, 12).getTime())
    const names = ['session-20261201-100000-1.jsonl', 'session-20261202-100000-1.jsonl', 'session-20261203-100000-1.jsonl', 'notes.txt']
    expect(sessionsToPrune(names, 2, 'session-20261203-100000-1.jsonl')).toEqual(['session-20261201-100000-1.jsonl'])
    // The current session is never deleted, even when it is the only one kept.
    expect(sessionsToPrune(names, 1, 'session-20261203-100000-1.jsonl')).toEqual(['session-20261201-100000-1.jsonl', 'session-20261202-100000-1.jsonl'])
    expect(sessionsToPrune(names, 10, 'x')).toEqual([])
  })

  it('caps a session: then only warnings and errors, then nothing', () => {
    expect(admitEntry('debug', 10, 100)).toBe('write')
    expect(admitEntry('info', 120, 100)).toBe('skip')
    expect(admitEntry('error', 120, 100)).toBe('write')
    expect(admitEntry('error', 150, 100)).toBe('stop')
    expect(clampLimit('keepSessions', 0)).toBe(1)
    expect(clampLimit('maxSessionMb', 'x')).toBe(5)
    expect(clampLimit('maxSessionMb', 500)).toBe(100)
  })
})
