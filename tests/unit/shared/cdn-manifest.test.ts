import { describe, expect, it } from 'vitest'
import { LLM_MODELS, LLM_TIERS } from '@shared/ai/llm-catalog'
import { cdnModelId, MODEL_NAMES } from '@shared/ai/model-names'
import { cdnPlatform, isCdnUrl } from '@shared/cdn/config'
import { coversFolder, installedFrom, isSafeRelativePath, missingFolders, planModel, readManifest, readRegistry, type ManifestModel } from '@shared/cdn/manifest'
import { createSpeedMeter, etaSeconds, formatBytes, formatDuration } from '@shared/cdn/transfer'

const sha = (c: string) => c.repeat(64)
const file = (path: string, hash = sha('a'), size = 100) => ({ path, url: `https://cdn.formax3d.app/models/triposg/1.0.0/${path}`, size, sha256: hash })
const model = (over: Partial<ManifestModel> & Record<string, unknown> = {}) => ({ id: 'triposg', name: 'TripoSG', version: '1.0.0', required: true, minAppVersion: '1.0.0', files: [file('VAST-AI/TripoSG/model.safetensors'), file('VAST-AI/TripoSG/config.json', sha('b'), 10)], ...over })

describe('CDN addresses', () => {
  it('maps the running platform to the keys of latest.json', () => {
    expect(cdnPlatform('win32', 'x64')).toBe('windows-x64')
    expect(cdnPlatform('darwin', 'arm64')).toBe('macos-arm64')
    expect(cdnPlatform('linux', 'x64')).toBe('linux-x64')
    expect(cdnPlatform('freebsd', 'x64')).toBeNull()
    expect(cdnPlatform('win32', 'ia32')).toBeNull()
  })

  it('only accepts https addresses on the CDN host', () => {
    expect(isCdnUrl('https://cdn.formax3d.app/models/a.bin')).toBe(true)
    expect(isCdnUrl('http://cdn.formax3d.app/models/a.bin')).toBe(false)
    expect(isCdnUrl('https://cdn.formax3d.app.evil.example/a.bin')).toBe(false)
    expect(isCdnUrl('https://user@cdn.formax3d.app/a.bin')).toBe(false)
    expect(isCdnUrl('file:///etc/passwd')).toBe(false)
    expect(isCdnUrl(undefined)).toBe(false)
  })
})

describe('model manifest', () => {
  it('reads a valid manifest and normalises hashes', () => {
    const m = readManifest({ schema: 1, models: [model({ files: [file('a/b.bin', sha('A'))] })] })
    expect(m?.models).toHaveLength(1)
    expect(m?.models[0]).toMatchObject({ id: 'triposg', version: '1.0.0', required: true, minAppVersion: '1.0.0' })
    expect(m?.models[0]!.files[0]!.sha256).toBe(sha('a'))
  })

  it('rejects other schemas and drops malformed models without losing the good ones', () => {
    expect(readManifest({ schema: 2, models: [] })).toBeNull()
    expect(readManifest(null)).toBeNull()
    expect(readManifest({ schema: 1 })).toBeNull()
    const m = readManifest({
      schema: 1,
      models: [
        model(),
        model({ id: 'bad-url', files: [{ ...file('a.bin'), url: 'https://evil.example/a.bin' }] }),
        model({ id: 'bad-hash', files: [file('a.bin', 'xyz')] }),
        model({ id: 'bad-path', files: [file('../../outside.bin')] }),
        model({ id: 'no-file-list', files: 'x' }),
        model({ id: 'dup-path', files: [file('a.bin'), file('A.bin')] }),
        model({ id: 'Bad Id' }),
        model(), // same id again
        'nonsense',
      ],
    })
    expect(m?.models.map((x) => x.id)).toEqual(['triposg'])
  })

  it('keeps files inside the weights folder', () => {
    expect(isSafeRelativePath('microsoft/TRELLIS.2-4B/ckpts/model.safetensors')).toBe(true)
    for (const p of ['../x', 'a/../../x', '/abs', 'C:/x', 'a\\b', 'a//b', '', 'a/./b', 'a/con:x', 'a/name.', 3]) expect(isSafeRelativePath(p)).toBe(false)
  })

  it('plans a first install, an update and nothing to do', () => {
    const v1 = readManifest({ schema: 1, models: [model()] })!.models[0]!
    const first = planModel(v1, undefined, '1.0.0')
    expect(first).toMatchObject({ state: 'missing', bytes: 110, remove: [] })
    expect(first.download).toHaveLength(2)

    const installed = installedFrom(v1)
    expect(planModel(v1, installed, '1.0.0')).toMatchObject({ state: 'current', download: [], remove: [], bytes: 0 })

    // v2: one file changed, one kept, one removed, one added.
    const v2 = readManifest({ schema: 1, models: [model({ version: '2.0.0', files: [file('VAST-AI/TripoSG/model.safetensors', sha('c'), 300), file('VAST-AI/TripoSG/config.json', sha('b'), 10), file('VAST-AI/TripoSG/extra.json', sha('d'), 5)] })] })!.models[0]!
    const withOld = { ...installed, files: { ...installed.files, 'VAST-AI/TripoSG/old.bin': { sha256: sha('e'), size: 1 } } }
    const update = planModel(v2, withOld, '1.0.0')
    expect(update.state).toBe('outdated')
    expect(update.download.map((f) => f.path)).toEqual(['VAST-AI/TripoSG/model.safetensors', 'VAST-AI/TripoSG/extra.json'])
    expect(update.remove).toEqual(['VAST-AI/TripoSG/old.bin'])
    expect(update.bytes).toBe(305)

    // Same files under a new version number: nothing to download, but the registry must move on.
    const renamed = { ...v1, version: '1.0.1' }
    expect(planModel(renamed, installed, '1.0.0')).toMatchObject({ state: 'outdated', download: [], bytes: 0 })
  })

  it('does not download models that need a newer app', () => {
    const m = readManifest({ schema: 1, models: [model({ minAppVersion: '2.0.0' })] })!.models[0]!
    expect(planModel(m, undefined, '1.9.9')).toMatchObject({ state: 'incompatible', download: [], bytes: 0 })
    expect(planModel(m, undefined, '2.0.0').state).toBe('missing')
    const any = readManifest({ schema: 1, models: [model({ minAppVersion: undefined })] })!.models[0]!
    expect(planModel(any, undefined, '0.0.1').state).toBe('missing')
  })

  it('accepts a model without files: announced (and maybe required) but downloaded from elsewhere', () => {
    const m = readManifest({ schema: 1, models: [model({ id: 'hunyuan3d-2mini', files: [] })] })!.models[0]!
    expect(m.files).toEqual([])
    expect(planModel(m, undefined, '1.0.0')).toMatchObject({ state: 'missing', download: [], bytes: 0 })
    expect(planModel(m, installedFrom(m), '1.0.0').state).toBe('current')
    expect(coversFolder(m, 'tencent/Hunyuan3D-2mini')).toBe(false)
  })

  it('knows which weight folders the CDN serves', () => {
    const m = readManifest({ schema: 1, models: [model()] })!.models[0]!
    expect(coversFolder(m, 'VAST-AI/TripoSG')).toBe(true)
    expect(coversFolder(m, 'VAST-AI/Tripo')).toBe(false)
    expect(coversFolder(m, 'stabilityai/stable-diffusion-xl-base-1.0')).toBe(false)
  })

  it('reads the local registry and ignores what is broken', () => {
    const reg = readRegistry({ schema: 1, models: { triposg: { version: '1.0.0', files: { 'a/b.bin': { sha256: sha('A'), size: 3 }, '../x': { sha256: sha('a'), size: 1 }, 'c.bin': { sha256: 'nope', size: 1 } } }, broken: 'x' } })
    expect(reg.models.triposg).toEqual({ version: '1.0.0', files: { 'a/b.bin': { sha256: sha('a'), size: 3 } } })
    expect(reg.models.broken).toBeUndefined()
    expect(readRegistry('garbage')).toEqual({ schema: 1, models: {} })
  })
})

describe('download progress', () => {
  it('measures speed over the last seconds and estimates the time left', () => {
    let now = 0
    const meter = createSpeedMeter(() => now)
    expect(meter.sample(0)).toBe(0)
    now = 1000
    expect(meter.sample(2_000_000)).toBe(2_000_000)
    now = 2000
    expect(meter.sample(4_000_000)).toBe(2_000_000)
    // A stall shows up once the fast samples leave the window.
    now = 12000
    meter.sample(4_000_000)
    now = 13000
    expect(meter.sample(4_000_000)).toBe(0)
    expect(etaSeconds(10_000_000, 2_000_000)).toBe(5)
    expect(etaSeconds(10, 0)).toBeNull()
    expect(etaSeconds(0, 0)).toBe(0)
  })

  it('formats sizes and durations', () => {
    expect(formatBytes(4_200_000_000)).toBe('4.20 GB')
    expect(formatBytes(340_000_000)).toBe('340 MB')
    expect(formatBytes(12_000)).toBe('12 KB')
    expect(formatDuration(45)).toBe('45 s')
    expect(formatDuration(720)).toBe('12 min')
    expect(formatDuration(3900)).toBe('1 h 05 min')
  })
})

describe('manifest committed in the repository', () => {
  it('is valid: no model is dropped when the app reads it', async () => {
    const { readFile } = await import('node:fs/promises')
    const text = await readFile('cdn/models/manifest.json', 'utf8').catch(() => null)
    // Not built yet (scripts/cdn/build-manifest.mjs): nothing to check.
    if (text === null) return
    const json = JSON.parse(text) as { models: { id: string }[] }
    expect(readManifest(json)?.models.map((m) => m.id)).toEqual(json.models.map((m) => m.id))
  })
})

describe('model aliases', () => {
  it('gives every model a unique alias and a CDN id the manifest accepts', () => {
    const names = Object.values(MODEL_NAMES)
    expect(new Set(names.map((n) => n.alias)).size).toBe(names.length)
    expect(new Set(names.map((n) => n.cdnId)).size).toBe(names.length)
    for (const n of names) {
      expect(n.alias.startsWith('ForMax ')).toBe(true)
      expect(n.upstream.length).toBeGreaterThan(0)
      // The manifest drops models whose id it does not accept.
      expect(readManifest({ schema: 1, models: [{ id: n.cdnId, name: n.alias, version: '1.0.0', files: [] }] })?.models).toHaveLength(1)
    }
    expect(cdnModelId('hunyuan3d-2mini')).toBe('shape-medium')
    expect(cdnModelId('something-else')).toBe('something-else')
  })

  it('the CDN config in the repository only lists known aliases', async () => {
    const { readFile } = await import('node:fs/promises')
    const config = JSON.parse(await readFile('cdn/models.config.json', 'utf8')) as { models: { id: string; name: string }[] }
    // Managed models and the assistant's language models (ADR 0047).
    const aliases = [...Object.values(MODEL_NAMES).map((n) => ({ id: n.cdnId, alias: n.alias })), ...LLM_TIERS.map((t) => ({ id: LLM_MODELS[t].cdnId, alias: LLM_MODELS[t].alias }))]
    expect(new Set(aliases.map((a) => a.id)).size).toBe(aliases.length)
    for (const m of config.models) expect(aliases.find((a) => a.id === m.id)?.alias, m.id).toBe(m.name)
  })
})

describe('missingFolders (ADR 0047: models install only from the CDN)', () => {
  const model = {
    id: 'paint-max', name: 'ForMax Paint Max', version: '1.0.0', required: false,
    files: [{ path: 'microsoft/TRELLIS.2-4B/ckpts/a.safetensors', url: 'https://cdn.formax3d.app/models/paint-max/1.0.0/a', size: 1, sha256: 'a'.repeat(64) }],
  }

  it('lists the folders the CDN does not serve, all of them when the model is not published', () => {
    expect(missingFolders(model, ['microsoft/TRELLIS.2-4B'])).toEqual([])
    expect(missingFolders(model, ['microsoft/TRELLIS.2-4B', 'facebook/dinov3-vitl16-pretrain-lvd1689m'])).toEqual(['facebook/dinov3-vitl16-pretrain-lvd1689m'])
    expect(missingFolders(null, ['a/b', 'c/d'])).toEqual(['a/b', 'c/d'])
  })

  it('does not take a folder for another that only shares its prefix', () => {
    expect(missingFolders(model, ['microsoft/TRELLIS.2'])).toEqual(['microsoft/TRELLIS.2'])
  })
})

describe('models from their origin (source: "origin", ADR 0047)', () => {
  const entry = (extra: Record<string, unknown>) => readManifest({ schema: 1, models: [{ id: 'image-max', name: 'ForMax Image Max', version: '1.0.0', ...extra }] })?.models[0]

  it('reads the attribute only with no files of ours', () => {
    expect(entry({ source: 'origin', files: [] })?.source).toBe('origin')
    expect(entry({ files: [] })?.source).toBeUndefined()
    expect(entry({ source: 'somewhere', files: [] })?.source).toBeUndefined()
    const hosted = { path: 'a/b.bin', url: 'https://cdn.formax3d.app/models/image-max/1.0.0/a/b.bin', size: 1, sha256: 'b'.repeat(64) }
    expect(entry({ source: 'origin', files: [hosted] })?.source).toBeUndefined()
  })

  it('counts as published: nothing is missing on the CDN', () => {
    expect(missingFolders(entry({ source: 'origin', files: [] })!, ['tencent/HunyuanImage-3'])).toEqual([])
    expect(missingFolders(entry({ files: [] })!, ['tencent/HunyuanImage-3'])).toEqual(['tencent/HunyuanImage-3'])
  })
})
