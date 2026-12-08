import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory fs behind the Electron bridge.
const files = new Map<string, Uint8Array>()
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v))
const json = (p: string) => JSON.parse(new TextDecoder().decode(files.get(p)!))
;(globalThis as { window?: unknown }).window = {
  formax: {
    app: { getPaths: async () => ({ userData: '/ud' }) },
    fs: {
      readFile: async (p: string) => {
        const f = files.get(p)
        if (!f) throw new Error(`missing ${p}`)
        return f
      },
      readFileIfExists: async (p: string) => files.get(p) ?? null,
      writeFile: async (p: string, d: Uint8Array) => void files.set(p, d),
      deleteFile: async (p: string) => {
        for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k)
      },
      listDirs: async (p: string) => [...new Set([...files.keys()].filter((k) => k.startsWith(`${p}/`)).map((k) => k.slice(p.length + 1).split('/')[0]!))],
    },
    recent: { list: async () => recents },
  },
}
let recents: { path: string; name: string; openedAt: string }[] = []

const { useLibraryStore } = await import('@/stores/library-store')
const { useDocumentStore } = await import('@/stores/document-store')
const { cleanOrphanProjects } = await import('@/lib/library/project-library')
const { createProject } = await import('@/core/project/factory')
const { serializeProject } = await import('@/core/project/serialization')
const st = () => useLibraryStore.getState()
const asset = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, origin: 'ai', format: 'glb', vertices: 0, triangles: 0, textures: 0, rigged: false, animated: false, createdAt: '2026-01-01', collectionId: null, ...extra,
})
const settle = async () => {
  await vi.advanceTimersByTimeAsync(400)
  await vi.runAllTimersAsync()
}

describe('per-project libraries (ADR 0037)', () => {
  beforeAll(async () => {
    vi.useFakeTimers()
    // The old single library: two models and a material.
    files.set('/ud/library/index.json', enc({ version: 1, assets: [asset('torii'), asset('chest'), asset('wood', { kind: 'material' })], collections: [], defaultsSeeded: true }))
    for (const id of ['torii', 'chest', 'wood']) files.set(`/ud/library/assets/${id}.formax`, new Uint8Array([1]))
    await st().load()
  })
  beforeEach(() => useLibraryStore.setState({ view: 'project' }))

  it('the old library becomes the general one without its models', () => {
    expect(st().assets.map((a) => a.id)).toEqual(['wood'])
    expect(st().assets[0]!.scope).toBe('general')
    expect(files.has('/ud/library/assets/torii.formax')).toBe(false)
    expect(files.has('/ud/library/assets/wood.formax')).toBe(true)
    expect(json('/ud/library/index.json').modelsPurged).toBe(true)
  })

  it('opening a project shows its own (empty) library and writes nothing until it changes', async () => {
    await st().openProject('prj_a')
    expect(st().assets.filter((a) => a.scope !== 'general')).toEqual([])
    await settle()
    expect([...files.keys()].some((k) => k.startsWith('/ud/projects/prj_a'))).toBe(false)
    st().addAsset(asset('box', { scope: 'project' }) as never)
    await settle()
    expect(json('/ud/projects/prj_a/library/index.json').assets.map((a: { id: string }) => a.id)).toEqual(['box'])
    expect(json('/ud/library/index.json').assets.map((a: { id: string }) => a.id)).toEqual(['wood'])
  })

  it('another project does not see it; the general library stays', async () => {
    await st().openProject('prj_b')
    expect(st().assets.map((a) => a.id)).toEqual(['wood'])
    await st().openProject('prj_a')
    expect(st().assets.map((a) => a.id).sort()).toEqual(['box', 'wood'])
  })

  it('copies assets to the general library with a new id', async () => {
    files.set('/ud/projects/prj_a/library/assets/box.formax', new Uint8Array([7]))
    expect(await st().copyAssets(['box', 'wood'], 'general')).toBe(1) // the material is shared already
    const copy = st().assets.find((a) => a.scope === 'general' && a.name === 'box')!
    expect(copy.id).not.toBe('box')
    expect(files.get(`/ud/library/assets/${copy.id}.formax`)).toEqual(new Uint8Array([7]))
  })

  it('"save as" moves the library to the new project id, keeping the old one', async () => {
    await st().rebindProject('prj_c')
    expect(st().projectId).toBe('prj_c')
    expect(files.get('/ud/projects/prj_c/library/assets/box.formax')).toEqual(new Uint8Array([7]))
    expect(json('/ud/projects/prj_c/library/index.json').assets.map((a: { id: string }) => a.id)).toEqual(['box'])
    expect(files.has('/ud/projects/prj_a/library/assets/box.formax')).toBe(true)
  })

  it('a project dropped without saving loses its library folder', async () => {
    await st().forgetProject('prj_a')
    expect([...files.keys()].some((k) => k.startsWith('/ud/projects/prj_a/'))).toBe(false)
  })

  it('reassignId renames the project in every undo step and keeps it clean', () => {
    const doc = useDocumentStore.getState()
    doc.newProject()
    doc.reassignId('prj_new')
    const s = useDocumentStore.getState()
    expect(s.history.present.id).toBe('prj_new')
    expect(s.history.present).toBe(s.saved)
  })

  it('start-up cleanup drops never-saved projects, keeps saved ones and those of recent files', async () => {
    const saved = createProject('Saved')
    files.set('/ud/projects/orphan/library/index.json', enc({}))
    files.set('/ud/projects/marked/library/index.json', enc({}))
    files.set('/ud/projects/marked/project.json', enc({ filePath: 'F:/a.formax' }))
    files.set(`/ud/projects/${saved.id}/library/index.json`, enc({}))
    files.set('F:/b.formax', serializeProject(saved))
    recents = [{ path: 'F:/b.formax', name: 'b', openedAt: 'x' }]
    await cleanOrphanProjects()
    const dirs = new Set([...files.keys()].filter((k) => k.startsWith('/ud/projects/')).map((k) => k.split('/')[3]))
    expect(dirs.has('orphan')).toBe(false)
    expect(dirs.has('marked')).toBe(true)
    expect(dirs.has(saved.id)).toBe(true)
    expect(files.has(`/ud/projects/${saved.id}/project.json`)).toBe(true) // marked now
  })
})
