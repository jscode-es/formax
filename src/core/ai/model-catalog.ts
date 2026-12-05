/**
 * AI › Manage models: one list for the local models and the cloud services, with search,
 * filters and pages. Pure (no React, no stores) so it is tested on its own.
 */

export type CatalogFilter = 'all' | 'local' | 'cloud' | 'installed'
export const CATALOG_FILTERS: readonly CatalogFilter[] = ['all', 'local', 'cloud', 'installed']

export interface CatalogEntry {
  id: string
  kind: 'local' | 'cloud'
  /** Local: installed. Cloud: its API key is saved. */
  ready: boolean
  /** Text the search looks into (name, task, provider, licence…), in any language. */
  searchText: string
}

/** Lower case without accents: "Texturizar" matches "texturízar", "Pequeño" matches "pequeno". */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

/** Entries that match every word of the query and the filter, in their original order. */
export function filterCatalog<T extends CatalogEntry>(entries: readonly T[], query: string, filter: CatalogFilter): T[] {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  return entries.filter((e) => {
    if (filter === 'local' && e.kind !== 'local') return false
    if (filter === 'cloud' && e.kind !== 'cloud') return false
    if (filter === 'installed' && !e.ready) return false
    const haystack = normalize(e.searchText)
    return words.every((w) => haystack.includes(w))
  })
}

export interface Page<T> {
  items: T[]
  /** 1-based, clamped to the pages that exist. */
  page: number
  pages: number
  /** 1-based index of the first and last item shown (0 when empty). */
  from: number
  to: number
  total: number
}

export function pageOf<T>(items: readonly T[], page: number, size: number): Page<T> {
  const perPage = Math.max(1, Math.floor(size))
  const pages = Math.max(1, Math.ceil(items.length / perPage))
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages)
  const start = (current - 1) * perPage
  const slice = items.slice(start, start + perPage)
  return { items: slice, page: current, pages, from: slice.length ? start + 1 : 0, to: start + slice.length, total: items.length }
}

/**
 * Page buttons to show: all of them when there are few, else the first, the last and the
 * neighbours of the current one, with 'gap' where pages are skipped.
 */
export function pageButtons(page: number, pages: number): (number | 'gap')[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages))
  const out: (number | 'gap')[] = []
  let last = 0
  for (const p of [...keep].sort((a, b) => a - b)) {
    if (p - last > 1) out.push('gap')
    out.push(p)
    last = p
  }
  return out
}
