import { describe, expect, it } from 'vitest'
import { allowedFileUrl, catalogStatus, compareVersions, entryProblem, pluginCatalogSchema, type CatalogEntry } from '@shared/types/plugin-catalog'

const sha = 'a'.repeat(64)
const raw = 'https://raw.githubusercontent.com/jscode-es/formax-plugins/v1/plugins/x'
function entry(files: CatalogEntry['files'], version = '1.2.0'): CatalogEntry {
  return { id: 'formax.noise', name: 'Ruido', version, permissions: ['scene:read'], files }
}
const good = entry([
  { path: 'plugin.json', url: `${raw}/plugin.json`, sha256: sha, size: 300 },
  { path: 'main.js', url: `${raw}/main.js`, sha256: sha, size: 2000 },
])

describe('plugin catalog', () => {
  it('accepts a well-formed catalog and rejects unsafe paths', () => {
    expect(pluginCatalogSchema.safeParse({ version: 1, plugins: [good] }).success).toBe(true)
    const bad = (path: string) => pluginCatalogSchema.safeParse({ version: 1, plugins: [entry([{ path, url: `${raw}/a`, sha256: sha, size: 1 }, good.files[0]!])] }).success
    expect(bad('../evil.js')).toBe(false)
    expect(bad('/etc/passwd')).toBe(false)
    expect(bad('a/../../b.js')).toBe(false)
    expect(bad('lib/util.js')).toBe(true)
  })

  it('only downloads over https from the catalog host', () => {
    expect(allowedFileUrl(`${raw}/main.js`)).toBe(true)
    expect(allowedFileUrl('http://raw.githubusercontent.com/x')).toBe(false)
    expect(allowedFileUrl('https://evil.example.com/main.js')).toBe(false)
    expect(allowedFileUrl('https://user:pw@raw.githubusercontent.com/x')).toBe(false)
    expect(allowedFileUrl('not a url')).toBe(false)
  })

  it('explains why an entry cannot be installed', () => {
    expect(entryProblem(good)).toBeNull()
    expect(entryProblem(entry([good.files[1]!, good.files[1]!]))).toBe('repeated file')
    expect(entryProblem(entry([good.files[1]!, { ...good.files[1]!, path: 'other.js' }]))).toBe('no plugin.json')
    expect(entryProblem(entry([good.files[0]!, { ...good.files[1]!, url: 'https://evil.example.com/main.js' }]))).toMatch(/not allowed/)
  })

  it('compares versions and tells install / update / installed / builtin apart', () => {
    expect(compareVersions('1.2.0', '1.10.0')).toBe(-1)
    expect(compareVersions('2.0.0', '2.0.0-beta.1')).toBe(1)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(catalogStatus(good, undefined)).toBe('available')
    expect(catalogStatus(good, { version: '1.1.0', source: 'user' })).toBe('update')
    expect(catalogStatus(good, { version: '1.2.0', source: 'user' })).toBe('installed')
    expect(catalogStatus(good, { version: '0.1.0', source: 'builtin' })).toBe('builtin')
  })
})
