import { describe, expect, it } from 'vitest'
import { DOWNLOAD_PAGE } from '@shared/cdn/config'
import { compareVersions, isVersion, MAX_NOTES, readLatest } from '@shared/update/version'

describe('update check', () => {
  it('compares semantic versions, releases above their pre-releases', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBeGreaterThan(0)
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.0.0', '1.0.0-beta.2')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0-beta.1', '1.0.0-beta.2')).toBeLessThan(0)
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0)
    expect(compareVersions('nonsense', '1.0.0')).toBe(0)
  })

  it('orders versions the way semver does for the cases the CDN publishes', () => {
    const sorted = ['1.0.0', '0.9.12', '1.0.0-rc.1', '1.2.0', '1.10.0', '1.0.1'].sort(compareVersions)
    expect(sorted).toEqual(['0.9.12', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.2.0', '1.10.0'])
    expect(compareVersions('2.0', '2.0.0')).toBe(0)
    expect(isVersion('1.2.3')).toBe(true)
    expect(isVersion('latest')).toBe(false)
    expect(isVersion(3)).toBe(false)
  })

  const sha = 'a'.repeat(64)
  const latest = {
    version: '1.1.0',
    minSupportedVersion: '1.0.0',
    notes: '## Novedades\r\n- Algo\r\n',
    publishedAt: '2026-12-01T10:00:00Z',
    platforms: {
      'windows-x64': { url: 'https://cdn.formax3d.app/app/1.1.0/ForMax-Setup-1.1.0.exe', size: 123, sha256: sha.toUpperCase() },
      'linux-x64': { url: 'https://evil.example/ForMax.AppImage', size: 123, sha256: sha },
    },
  }

  it('reads latest.json: newer version, notes, date and the installer of this platform', () => {
    const r = readLatest('1.0.2', latest, 'windows-x64')
    expect(r).toMatchObject({ current: '1.0.2', latest: '1.1.0', available: true, url: DOWNLOAD_PAGE, notes: '## Novedades\n- Algo', publishedAt: '2026-12-01T10:00:00Z' })
    expect(r.mandatory).toBeUndefined()
    expect(r.download).toEqual({ url: 'https://cdn.formax3d.app/app/1.1.0/ForMax-Setup-1.1.0.exe', size: 123, sha256: sha })
  })

  it('an installed version below minSupportedVersion must update', () => {
    expect(readLatest('0.9.0', latest, 'windows-x64').mandatory).toBe(true)
    expect(readLatest('1.0.0', latest, 'windows-x64').mandatory).toBeUndefined()
    // Nothing newer to move to: never mandatory, whatever the JSON says.
    expect(readLatest('1.1.0', { ...latest, minSupportedVersion: '9.0.0' }, 'windows-x64')).toMatchObject({ available: false })
    expect(readLatest('1.1.0', { ...latest, minSupportedVersion: '9.0.0' }, 'windows-x64').mandatory).toBeUndefined()
  })

  it('only offers installers hosted on the CDN, for the right platform, with a valid hash', () => {
    expect(readLatest('1.0.0', latest, 'linux-x64').download).toBeUndefined()
    expect(readLatest('1.0.0', latest, 'macos-arm64').download).toBeUndefined()
    expect(readLatest('1.0.0', latest, null).download).toBeUndefined()
    const bad = { ...latest, platforms: { 'windows-x64': { url: 'https://cdn.formax3d.app/app/x.exe', size: 123, sha256: 'abc' } } }
    expect(readLatest('1.0.0', bad, 'windows-x64').download).toBeUndefined()
    const http = { ...latest, platforms: { 'windows-x64': { url: 'http://cdn.formax3d.app/app/x.exe', size: 123, sha256: sha } } }
    expect(readLatest('1.0.0', http, 'windows-x64').download).toBeUndefined()
  })

  it('treats a malformed latest.json as "no update"', () => {
    for (const json of [null, 'x', {}, { version: 'latest' }, { version: 12 }]) {
      expect(readLatest('1.0.0', json, 'windows-x64')).toEqual({ current: '1.0.0', latest: null, available: false, url: DOWNLOAD_PAGE })
    }
    expect(readLatest('1.0.0', { version: '1.0.0' }, 'windows-x64').available).toBe(false)
    expect(readLatest('1.0.0', { version: 'v1.2.0', notes: 'x'.repeat(MAX_NOTES + 50) }, null).notes).toHaveLength(MAX_NOTES + 1)
    expect(readLatest('1.0.0', { version: '1.2.0', notes: '  ', publishedAt: 'nope' }, null)).not.toHaveProperty('notes')
  })
})
