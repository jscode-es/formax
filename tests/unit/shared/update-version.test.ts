import { describe, expect, it } from 'vitest'
import { compareVersions, MAX_NOTES, readRelease, RELEASES_PAGE } from '@shared/update/version'

describe('update check', () => {
  it('compares semantic versions, releases above their pre-releases', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBeGreaterThan(0)
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.0.0', '1.0.0-beta.2')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0-beta.1', '1.0.0-beta.2')).toBeLessThan(0)
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0)
    expect(compareVersions('nonsense', '1.0.0')).toBe(0)
  })

  it('reads the latest release and only trusts links to the releases page', () => {
    const r = readRelease('0.1.0', { tag_name: 'v0.2.0', html_url: `${RELEASES_PAGE}/tag/v0.2.0` })
    expect(r.available).toBe(true)
    expect(r.latest).toBe('0.2.0')
    expect(r.url).toBe(`${RELEASES_PAGE}/tag/v0.2.0`)
    expect(readRelease('0.1.0', { tag_name: 'v0.2.0', html_url: 'https://evil.example/x' }).url).toBe(RELEASES_PAGE)
    expect(readRelease('0.2.0', { tag_name: 'v0.2.0' }).available).toBe(false)
    expect(readRelease('0.1.0', { tag_name: 'v0.3.0', prerelease: true }).available).toBe(false)
    expect(readRelease('0.1.0', null).available).toBe(false)
  })

  it('keeps the release notes (trimmed) and the publication date', () => {
    const r = readRelease('0.1.0', { tag_name: 'v0.2.0', body: '## Novedades\r\n- Algo\r\n', published_at: '2026-12-01T10:00:00Z' })
    expect(r.notes).toBe('## Novedades\n- Algo')
    expect(r.publishedAt).toBe('2026-12-01T10:00:00Z')
    expect(readRelease('0.1.0', { tag_name: 'v0.2.0', body: 'x'.repeat(MAX_NOTES + 50) }).notes).toHaveLength(MAX_NOTES + 1)
    expect(readRelease('0.1.0', { tag_name: 'v0.2.0', body: '  ', published_at: 'nope' })).not.toHaveProperty('notes')
    expect(readRelease('0.1.0', { tag_name: 'v0.2.0', published_at: 'nope' })).not.toHaveProperty('publishedAt')
  })
})
