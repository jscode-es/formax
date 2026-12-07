import { describe, expect, it } from 'vitest'
import { MAX_URL_LENGTH, buildIssueUrl, isDraftValid, issueTitle } from '@/lib/feedback/issue'

const params = (url: string) => new URL(url).searchParams

describe('feedback issue url', () => {
  it('pre-fills the bug template fields', () => {
    const url = buildIssueUrl({ kind: 'bug', title: 'Crash on export', description: 'The app closes when exporting GLB.', details: '1. Open\n2. Export', system: 'ForMax 1.0' })
    expect(url.startsWith('https://github.com/jscode-es/formax/issues/new?')).toBe(true)
    const p = params(url)
    expect(p.get('template')).toBe('bug_report.yml')
    expect(p.get('title')).toBe('[Bug] Crash on export')
    expect(p.get('description')).toBe('The app closes when exporting GLB.')
    expect(p.get('details')).toBe('1. Open\n2. Export')
    expect(p.get('system')).toBe('ForMax 1.0')
  })

  it('uses the feature template and omits empty fields', () => {
    const p = params(buildIssueUrl({ kind: 'feature', title: 'Dark  theme', description: 'Please add a darker theme.', details: '  ' }))
    expect(p.get('template')).toBe('feature_request.yml')
    expect(p.get('title')).toBe('[Feature] Dark theme')
    expect(p.has('details')).toBe(false)
    expect(p.has('system')).toBe(false)
  })

  it('keeps long reports under the url limit', () => {
    const url = buildIssueUrl({ kind: 'bug', title: 'Long', description: 'á'.repeat(5000), details: 'x'.repeat(9000), system: 'GPU' })
    expect(url.length).toBeLessThanOrEqual(MAX_URL_LENGTH)
    expect(params(url).get('details')).toContain('…(truncated)')
    expect(params(url).get('system')).toBe('GPU')
  })

  it('validates the minimum content', () => {
    expect(isDraftValid({ kind: 'bug', title: 'ab', description: 'long enough text' })).toBe(false)
    expect(isDraftValid({ kind: 'bug', title: 'Title', description: 'short' })).toBe(false)
    expect(isDraftValid({ kind: 'bug', title: 'Title', description: 'long enough text' })).toBe(true)
    expect(issueTitle({ kind: 'bug', title: 'x'.repeat(300), description: '' }).length).toBe(126)
  })
})
