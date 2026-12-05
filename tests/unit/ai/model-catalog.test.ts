import { describe, expect, it } from 'vitest'
import { filterCatalog, normalize, pageButtons, pageOf, type CatalogEntry } from '@/core/ai/model-catalog'
import { enginesToStop } from '../../../electron/main/ai/runtime/engine-policy'

const entries: CatalogEntry[] = [
  { id: 'hunyuan', kind: 'local', ready: true, searchText: 'Hunyuan3D-2 mini · Forma · Tencent Hunyuan 3D 2.0 Community License' },
  { id: 'paint', kind: 'local', ready: false, searchText: 'Hunyuan3D-2 Paint · Textura · Tencent' },
  { id: 'triposg', kind: 'local', ready: false, searchText: 'TripoSG · Forma · MIT' },
  { id: 'meshy', kind: 'cloud', ready: true, searchText: 'Meshy · Nube · API' },
  { id: 'tripo', kind: 'cloud', ready: false, searchText: 'Tripo · Nube · API' },
]
const ids = (list: CatalogEntry[]) => list.map((e) => e.id)

describe('filterCatalog', () => {
  it('matches every word, ignoring case and accents', () => {
    expect(normalize('  Diseño ÁÉ ')).toBe('diseno ae')
    expect(ids(filterCatalog(entries, 'hunyuan textura', 'all'))).toEqual(['paint'])
    expect(ids(filterCatalog(entries, 'TRIPO', 'all'))).toEqual(['triposg', 'tripo'])
    expect(ids(filterCatalog(entries, 'licénse', 'all'))).toEqual(['hunyuan'])
    expect(filterCatalog(entries, '   ', 'all')).toHaveLength(5)
  })

  it('filters by kind and by ready (installed or key saved)', () => {
    expect(ids(filterCatalog(entries, '', 'local'))).toEqual(['hunyuan', 'paint', 'triposg'])
    expect(ids(filterCatalog(entries, '', 'cloud'))).toEqual(['meshy', 'tripo'])
    expect(ids(filterCatalog(entries, '', 'installed'))).toEqual(['hunyuan', 'meshy'])
    expect(ids(filterCatalog(entries, 'tripo', 'cloud'))).toEqual(['tripo'])
  })
})

describe('pageOf', () => {
  const items = Array.from({ length: 12 }, (_, i) => i + 1)

  it('slices pages and reports the range', () => {
    expect(pageOf(items, 1, 5)).toMatchObject({ items: [1, 2, 3, 4, 5], page: 1, pages: 3, from: 1, to: 5, total: 12 })
    expect(pageOf(items, 3, 5)).toMatchObject({ items: [11, 12], from: 11, to: 12 })
  })

  it('clamps out-of-range pages (e.g. after a search narrows the list)', () => {
    expect(pageOf(items, 9, 5).page).toBe(3)
    expect(pageOf(items, 0, 5).page).toBe(1)
    expect(pageOf([], 4, 5)).toMatchObject({ items: [], page: 1, pages: 1, from: 0, to: 0, total: 0 })
  })
})

describe('pageButtons', () => {
  it('shows every page when there are few, else the ends and the neighbours', () => {
    expect(pageButtons(2, 3)).toEqual([1, 2, 3])
    expect(pageButtons(5, 10)).toEqual([1, 'gap', 4, 5, 6, 'gap', 10])
    expect(pageButtons(1, 10)).toEqual([1, 2, 'gap', 10])
    expect(pageButtons(10, 10)).toEqual([1, 'gap', 9, 10])
  })
})

describe('enginesToStop', () => {
  it('stops idle engines other than the one starting, never a busy one', () => {
    expect(enginesToStop([{ id: 'triposg', busy: false }, { id: 'paint', busy: false }, { id: 'mini', busy: true }], 'paint')).toEqual(['triposg'])
    expect(enginesToStop([], 'mini')).toEqual([])
  })
})
