import { create } from 'zustand'
import { DEMO_ASSETS, DEMO_COLLECTIONS } from '@/library/demo-assets'
import { deleteAssetFile, deleteProjectData, hasLibraryStorage, loadIndex, readAssetBytes, saveIndex, writeAssetBytes, type LibraryIndex, type StorageScope } from '@/library/storage'
import { withDefaultCollections } from '@/library/default-collections'
import i18n from '@/i18n'
import type { AiStyle } from '@/core/ai/style'
import { COLLECTION_COLORS, type LibraryAsset, type LibraryCollection, type LibraryOriginFilter, type LibraryScope, type LibrarySort } from '@/library/types'
const newId = () => `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

interface LibraryState {
  /** True once the general library has been read (its persistence starts after that). */
  loaded: boolean
  /**
   * Assets and folders of both libraries (ADR 0037): the open project's and the general one,
   * told apart by `scope`. Materials are always general.
   */
  assets: LibraryAsset[]
  collections: LibraryCollection[]
  /** Project whose library is loaded (null until the first project opens). */
  projectId: string | null
  /** Library shown in the panel. */
  view: LibraryScope
  setView: (view: LibraryScope) => void
  /** AI styles (B6.7), reusable across projects. */
  styles: AiStyle[]
  /** Adds the style or replaces the one with the same id. */
  saveStyle: (style: AiStyle) => void
  deleteStyle: (id: string) => void
  /** Open collection; null = library root. */
  currentId: string | null
  query: string
  origin: LibraryOriginFilter
  sort: LibrarySort
  size: 'sm' | 'lg'
  /** Active asset (last clicked; anchor of Shift+click ranges and shown in Options). */
  selectedId: string | null
  /** Every selected asset (Ctrl+click toggles, Shift+click selects a range). */
  selectedIds: string[]

  setQuery: (query: string) => void
  setOrigin: (origin: LibraryOriginFilter) => void
  setSort: (sort: LibrarySort) => void
  toggleSize: () => void
  select: (id: string | null) => void
  /** Ctrl/Cmd+click: adds or removes one asset. */
  toggleSelect: (id: string) => void
  /** Shift+click: the assets from the active one to `id`, in the visible order. */
  selectRange: (order: readonly string[], id: string) => void

  openCollection: (id: string | null) => void
  /** New folder in `scope` (default: the library shown). */
  createCollection: (data: { name: string; color?: string; icon?: string }, parentId: string | null, scope?: LibraryScope) => string
  updateCollection: (id: string, patch: Partial<Pick<LibraryCollection, 'name' | 'color' | 'icon'>>) => void
  /** Deletes the folder; its sub-folders and assets move up to its parent. */
  deleteCollection: (id: string) => void
  moveAsset: (assetId: string, collectionId: string | null) => void
  moveCollection: (id: string, parentId: string | null) => void

  /** Reads the general library (once, at start-up). */
  load: () => Promise<void>
  /** Shows the library of another project (saving the current one first). */
  openProject: (projectId: string) => Promise<void>
  /** "Save as": the project gets a new id; its library files are copied there and followed. */
  rebindProject: (projectId: string) => Promise<void>
  /** A project closed without ever being saved: its library goes too. */
  forgetProject: (projectId: string) => Promise<void>
  /** Copies assets to the other library (new ids, at its root). Returns how many were copied. */
  copyAssets: (ids: readonly string[], target: LibraryScope) => Promise<number>
  addAsset: (asset: LibraryAsset) => void
  updateAsset: (id: string, patch: Partial<Omit<LibraryAsset, 'id'>>) => void
  removeAsset: (id: string) => void
}

const GENERAL: StorageScope = { scope: 'general' }

/** Library of an asset or folder (missing = project). */
export const scopeOf = (x: { scope?: LibraryScope } | undefined): LibraryScope => (x?.scope === 'general' ? 'general' : 'project')
export const isGeneral = (x: { scope?: LibraryScope }) => x.scope === 'general'

/** Where a library's files live, for the open project. */
export function storageOf(scope: LibraryScope, projectId: string | null): StorageScope {
  if (scope === 'general') return GENERAL
  if (!projectId) throw new Error('No project library is open')
  return { scope: 'project', projectId }
}

/** Assets the panel shows for a library: the project one also lists the shared materials under "Materials". */
export function assetsInView(assets: LibraryAsset[], view: LibraryScope, origin: LibraryOriginFilter): LibraryAsset[] {
  return assets.filter((a) => scopeOf(a) === view || (view === 'project' && origin === 'material' && a.kind === 'material'))
}

/** Ids from `anchor` to `id` (both included) in `order`; just `id` without a visible anchor. */
export function rangeIds(order: readonly string[], anchor: string | null, id: string): string[] {
  const a = anchor ? order.indexOf(anchor) : -1
  const b = order.indexOf(id)
  if (a < 0 || b < 0) return [id]
  return order.slice(Math.min(a, b), Math.max(a, b) + 1)
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  loaded: false,
  assets: [],
  collections: [],
  projectId: null,
  view: 'project',
  setView: (view) => set({ view, currentId: null, query: '', selectedId: null, selectedIds: [] }),
  styles: [],
  saveStyle: (style) =>
    set((s) => ({ styles: s.styles.some((x) => x.id === style.id) ? s.styles.map((x) => (x.id === style.id ? style : x)) : [...s.styles, style] })),
  deleteStyle: (id) => set((s) => ({ styles: s.styles.filter((x) => x.id !== id) })),
  currentId: null,
  query: '',
  origin: 'all',
  sort: 'recent',
  size: 'sm',
  selectedId: null,
  selectedIds: [],

  setQuery: (query) => set({ query }),
  setOrigin: (origin) => set({ origin }),
  setSort: (sort) => set({ sort }),
  toggleSize: () => set((s) => ({ size: s.size === 'sm' ? 'lg' : 'sm' })),
  select: (selectedId) => set({ selectedId, selectedIds: selectedId ? [selectedId] : [] }),
  toggleSelect: (id) =>
    set((s) => {
      const has = s.selectedIds.includes(id)
      const selectedIds = has ? s.selectedIds.filter((x) => x !== id) : [...s.selectedIds, id]
      return { selectedIds, selectedId: has ? (s.selectedId === id ? (selectedIds.at(-1) ?? null) : s.selectedId) : id }
    }),
  selectRange: (order, id) => set((s) => ({ selectedIds: rangeIds(order, s.selectedId, id) })),

  openCollection: (currentId) => set({ currentId, query: '' }),
  createCollection: ({ name, color, icon }, parentId, scope) => {
    const id = newId()
    const fallback = COLLECTION_COLORS[get().collections.length % COLLECTION_COLORS.length]!
    const where = scope ?? get().view
    // A parent from the other library would hide the folder: put it at the root instead.
    const parent = parentId && scopeOf(get().collections.find((c) => c.id === parentId)) === where ? parentId : null
    set((s) => ({
      collections: [...s.collections, { id, name, parentId: parent, color: color ?? fallback, icon, createdAt: new Date().toISOString(), scope: where }],
    }))
    return id
  },
  updateCollection: (id, patch) => set((s) => ({ collections: s.collections.map((c) => (c.id === id ? { ...c, ...patch } : c)) })),
  deleteCollection: (id) =>
    set((s) => {
      const target = s.collections.find((c) => c.id === id)
      if (!target) return s
      const parent = target.parentId
      return {
        collections: s.collections.filter((c) => c.id !== id).map((c) => (c.parentId === id ? { ...c, parentId: parent } : c)),
        assets: s.assets.map((a) => (a.collectionId === id ? { ...a, collectionId: parent } : a)),
        currentId: s.currentId === id ? parent : s.currentId,
      }
    }),
  moveAsset: (assetId, collectionId) =>
    set((s) => {
      const asset = s.assets.find((a) => a.id === assetId)
      // Folders only hold assets of their own library.
      if (!asset || (collectionId && scopeOf(s.collections.find((c) => c.id === collectionId)) !== scopeOf(asset))) return s
      return { assets: s.assets.map((a) => (a.id === assetId ? { ...a, collectionId } : a)) }
    }),
  load: async () => {
    if (!hasLibraryStorage()) {
      // Plain browser (UI preview): show demo content, nothing is persisted.
      set({ assets: DEMO_ASSETS, collections: DEMO_COLLECTIONS, loaded: true })
      return
    }
    const index = await loadIndex(GENERAL)
    let assets = index.assets
    // Once (ADR 0037): the old single library becomes the general one without its models, which
    // the user chose to remove (materials, folders and styles stay).
    if (!index.modelsPurged) {
      const models = assets.filter((a) => a.kind !== 'material')
      for (const m of models) await deleteAssetFile(GENERAL, m.id).catch((err) => console.error('[library] purge failed', err))
      assets = assets.filter((a) => a.kind === 'material')
    }
    const collections = withDefaultCollections(index.collections, index.defaultsSeeded === true, (key) => i18n.t(`library.defaults.${key}`), newId, new Date().toISOString()).map(
      (c) => ({ ...c, scope: 'general' as const }),
    )
    set((s) => ({ assets: [...s.assets.filter((x) => !isGeneral(x)), ...assets], collections: [...s.collections.filter((c) => !isGeneral(c)), ...collections], styles: index.styles ?? [], loaded: true }))
    if (!index.defaultsSeeded || !index.modelsPurged) await saveGeneral()
  },
  openProject: async (projectId) => {
    if (!hasLibraryStorage() || get().projectId === projectId) return
    await flushSaves()
    const index = await loadIndex({ scope: 'project', projectId })
    // Starter folders for a new project library (saved with its first change).
    const collections = withDefaultCollections(index.collections, index.defaultsSeeded === true, (key) => i18n.t(`library.defaults.${key}`), newId, new Date().toISOString()).map(
      (c) => ({ ...c, scope: 'project' as const }),
    )
    set((s) => ({
      projectId,
      assets: [...index.assets, ...s.assets.filter(isGeneral)],
      collections: [...collections, ...s.collections.filter(isGeneral)],
      currentId: s.view === 'project' ? null : s.currentId,
      selectedId: null,
      selectedIds: [],
    }))
  },
  rebindProject: async (projectId) => {
    const from = get().projectId
    if (!hasLibraryStorage() || !from || from === projectId) return set({ projectId })
    await flushSaves()
    const to: StorageScope = { scope: 'project', projectId }
    for (const a of get().assets.filter((x) => !isGeneral(x))) {
      try {
        await writeAssetBytes(to, a.id, await readAssetBytes({ scope: 'project', projectId: from }, a.id))
      } catch (err) {
        console.error('[library] copy failed', a.id, err)
      }
    }
    set({ projectId })
    await saveProject()
  },
  forgetProject: async (projectId) => {
    if (!hasLibraryStorage()) return
    await flushSaves()
    await deleteProjectData(projectId).catch((err) => console.error('[library] cleanup failed', err))
  },
  copyAssets: async (ids, target) => {
    const { assets, projectId } = get()
    let copied = 0
    for (const asset of assets.filter((a) => ids.includes(a.id) && scopeOf(a) !== target)) {
      // Materials are shared by every project already.
      if (asset.kind === 'material' || !hasLibraryStorage()) continue
      const id = `asset_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
      try {
        await writeAssetBytes(storageOf(target, projectId), id, await readAssetBytes(storageOf(scopeOf(asset), projectId), asset.id))
      } catch (err) {
        console.error('[library] copy failed', asset.id, err)
        continue
      }
      set((s) => ({ assets: [{ ...asset, id, scope: target, collectionId: null, createdAt: new Date().toISOString() }, ...s.assets] }))
      copied++
    }
    return copied
  },
  addAsset: (asset) => set((s) => ({ assets: [asset, ...s.assets], selectedId: asset.id, selectedIds: [asset.id] })),
  updateAsset: (id, patch) => set((s) => ({ assets: s.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
  removeAsset: (id) =>
    set((s) => ({ assets: s.assets.filter((a) => a.id !== id), selectedId: s.selectedId === id ? null : s.selectedId, selectedIds: s.selectedIds.filter((x) => x !== id) })),
  moveCollection: (id, parentId) => {
    // Never move a folder into itself or one of its descendants.
    if (parentId && (parentId === id || isDescendant(get().collections, parentId, id))) return
    set((s) => ({ collections: s.collections.map((c) => (c.id === id ? { ...c, parentId } : c)) }))
  },
}))

/** True if `id` is inside `ancestorId` (at any depth). */
export function isDescendant(collections: LibraryCollection[], id: string, ancestorId: string): boolean {
  let current = collections.find((c) => c.id === id)
  while (current?.parentId) {
    if (current.parentId === ancestorId) return true
    current = collections.find((c) => c.id === current!.parentId)
  }
  return false
}

/** Root → … → collection. */
export function collectionPath(collections: LibraryCollection[], id: string | null): LibraryCollection[] {
  const path: LibraryCollection[] = []
  let current = collections.find((c) => c.id === id)
  while (current) {
    path.unshift(current)
    current = collections.find((c) => c.id === current!.parentId)
  }
  return path
}

/** Assets inside a collection, including sub-folders. */
export function countAssets(assets: LibraryAsset[], collections: LibraryCollection[], id: string): number {
  return assets.filter((a) => a.collectionId && (a.collectionId === id || isDescendant(collections, a.collectionId, id))).length
}

/** Flattened tree (depth-first) for "Move to…" menus. */
export function flattenCollections(collections: LibraryCollection[], parentId: string | null = null, depth = 0): { c: LibraryCollection; depth: number }[] {
  return collections
    .filter((c) => c.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((c) => [{ c, depth }, ...flattenCollections(collections, c.id, depth + 1)])
}

/** Applies search, origin filter and sort. */
export function filterAssets(assets: LibraryAsset[], query: string, origin: LibraryOriginFilter, sort: LibrarySort) {
  const q = query.trim().toLowerCase()
  const result = assets.filter(
    (a) =>
      (origin === 'all' || (origin === 'material' ? a.kind === 'material' : a.origin === origin)) &&
      (!q || a.name.toLowerCase().includes(q) || a.prompt?.toLowerCase().includes(q) || a.format.includes(q)),
  )
  return result.sort((a, b) =>
    sort === 'name' ? a.name.localeCompare(b.name) : sort === 'triangles' ? b.triangles - a.triangles : b.createdAt.localeCompare(a.createdAt),
  )
}

// Persist each library's index (debounced) when its assets, folders (or, general, styles) change.
const indexOf = (s: LibraryState, scope: LibraryScope): LibraryIndex => ({
  version: 1,
  assets: s.assets.filter((a) => scopeOf(a) === scope),
  collections: s.collections.filter((c) => scopeOf(c) === scope),
  ...(scope === 'general' ? { styles: s.styles, modelsPurged: true } : {}),
  defaultsSeeded: true,
})
const sameScope = (a: { scope?: LibraryScope }[], b: { scope?: LibraryScope }[], scope: LibraryScope) => {
  const x = a.filter((i) => scopeOf(i) === scope)
  const y = b.filter((i) => scopeOf(i) === scope)
  return x.length === y.length && x.every((v, i) => v === y[i])
}

async function saveGeneral(): Promise<void> {
  await saveIndex(GENERAL, indexOf(useLibraryStore.getState(), 'general')).catch((err) => console.error('[library] save failed', err))
}
async function saveProject(): Promise<void> {
  const s = useLibraryStore.getState()
  if (s.projectId) await saveIndex({ scope: 'project', projectId: s.projectId }, indexOf(s, 'project')).catch((err) => console.error('[library] save failed', err))
}

let generalTimer: ReturnType<typeof setTimeout> | undefined
let projectTimer: ReturnType<typeof setTimeout> | undefined
let pending: Promise<void> = Promise.resolve()

/** The open project's library index, as saved (for packing it with the project). */
export const projectLibraryIndex = (): LibraryIndex => indexOf(useLibraryStore.getState(), 'project')

/** Writes any change still waiting for its debounce (before switching or dropping a project). */
export async function flushLibrarySaves(): Promise<void> {
  return flushSaves()
}

/** Writes any change still waiting for its debounce (before switching or dropping a project). */
async function flushSaves(): Promise<void> {
  if (generalTimer) {
    clearTimeout(generalTimer)
    generalTimer = undefined
    pending = pending.then(saveGeneral)
  }
  if (projectTimer) {
    clearTimeout(projectTimer)
    projectTimer = undefined
    pending = pending.then(saveProject)
  }
  await pending
}

useLibraryStore.subscribe((s, prev) => {
  if (!s.loaded || !hasLibraryStorage()) return
  if (s.styles !== prev.styles || !sameScope(s.assets, prev.assets, 'general') || !sameScope(s.collections, prev.collections, 'general')) {
    clearTimeout(generalTimer)
    generalTimer = setTimeout(() => {
      generalTimer = undefined
      pending = pending.then(saveGeneral)
    }, 300)
  }
  // Opening a project is not a change: its folder is only written once something changes in it.
  if (s.projectId && s.projectId === prev.projectId && (!sameScope(s.assets, prev.assets, 'project') || !sameScope(s.collections, prev.collections, 'project'))) {
    clearTimeout(projectTimer)
    projectTimer = setTimeout(() => {
      projectTimer = undefined
      pending = pending.then(saveProject)
    }, 300)
  }
})
