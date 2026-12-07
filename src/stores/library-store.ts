import { create } from 'zustand'
import { DEMO_ASSETS, DEMO_COLLECTIONS } from '@/library/demo-assets'
import { hasLibraryStorage, loadIndex, saveIndex } from '@/library/storage'
import { withDefaultCollections } from '@/library/default-collections'
import i18n from '@/i18n'
import type { AiStyle } from '@/core/ai/style'
import { COLLECTION_COLORS, type LibraryAsset, type LibraryCollection, type LibraryOriginFilter, type LibrarySort } from '@/library/types'
const newId = () => `col-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

interface LibraryState {
  /** True once the on-disk library has been read (persistence starts after that). */
  loaded: boolean
  assets: LibraryAsset[]
  collections: LibraryCollection[]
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
  selectedId: string | null

  setQuery: (query: string) => void
  setOrigin: (origin: LibraryOriginFilter) => void
  setSort: (sort: LibrarySort) => void
  toggleSize: () => void
  select: (id: string | null) => void

  openCollection: (id: string | null) => void
  createCollection: (data: { name: string; color?: string; icon?: string }, parentId: string | null) => string
  updateCollection: (id: string, patch: Partial<Pick<LibraryCollection, 'name' | 'color' | 'icon'>>) => void
  /** Deletes the folder; its sub-folders and assets move up to its parent. */
  deleteCollection: (id: string) => void
  moveAsset: (assetId: string, collectionId: string | null) => void
  moveCollection: (id: string, parentId: string | null) => void

  load: () => Promise<void>
  addAsset: (asset: LibraryAsset) => void
  updateAsset: (id: string, patch: Partial<Omit<LibraryAsset, 'id'>>) => void
  removeAsset: (id: string) => void
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  loaded: false,
  assets: [],
  collections: [],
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

  setQuery: (query) => set({ query }),
  setOrigin: (origin) => set({ origin }),
  setSort: (sort) => set({ sort }),
  toggleSize: () => set((s) => ({ size: s.size === 'sm' ? 'lg' : 'sm' })),
  select: (selectedId) => set({ selectedId }),

  openCollection: (currentId) => set({ currentId, query: '' }),
  createCollection: ({ name, color, icon }, parentId) => {
    const id = newId()
    const fallback = COLLECTION_COLORS[get().collections.length % COLLECTION_COLORS.length]!
    set((s) => ({
      collections: [...s.collections, { id, name, parentId, color: color ?? fallback, icon, createdAt: new Date().toISOString() }],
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
    set((s) => ({ assets: s.assets.map((a) => (a.id === assetId ? { ...a, collectionId } : a)) })),
  load: async () => {
    if (!hasLibraryStorage()) {
      // Plain browser (UI preview): show demo content, nothing is persisted.
      set({ assets: DEMO_ASSETS, collections: DEMO_COLLECTIONS, loaded: true })
      return
    }
    const index = await loadIndex()
    // Starter folders, once (B3.5): a new library is easier to organise from the first asset.
    const collections = withDefaultCollections(index.collections, index.defaultsSeeded === true, (key) => i18n.t(`library.defaults.${key}`), newId, new Date().toISOString())
    set({ assets: index.assets, collections, styles: index.styles ?? [], loaded: true })
    if (!index.defaultsSeeded) void saveIndex({ version: 1, assets: index.assets, collections, styles: index.styles ?? [], defaultsSeeded: true }).catch((err) => console.error('[library] save failed', err))
  },
  addAsset: (asset) => set((s) => ({ assets: [asset, ...s.assets], selectedId: asset.id })),
  updateAsset: (id, patch) => set((s) => ({ assets: s.assets.map((a) => (a.id === id ? { ...a, ...patch } : a)) })),
  removeAsset: (id) => set((s) => ({ assets: s.assets.filter((a) => a.id !== id), selectedId: s.selectedId === id ? null : s.selectedId })),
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

// Persist the index (debounced) whenever assets, collections or styles change.
let saveTimer: ReturnType<typeof setTimeout> | undefined
useLibraryStore.subscribe((s, prev) => {
  if (!s.loaded || !hasLibraryStorage() || (s.assets === prev.assets && s.collections === prev.collections && s.styles === prev.styles)) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const { assets, collections, styles } = useLibraryStore.getState()
    void saveIndex({ version: 1, assets, collections, styles, defaultsSeeded: true }).catch((err) => console.error('[library] save failed', err))
  }, 300)
})
