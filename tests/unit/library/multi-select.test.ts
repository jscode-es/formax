import { beforeEach, describe, expect, it } from 'vitest'
import { rangeIds, useLibraryStore } from '@/stores/library-store'

const st = () => useLibraryStore.getState()

describe('library multi-selection', () => {
  beforeEach(() => useLibraryStore.setState({ selectedId: null, selectedIds: [] }))

  it('ranges go from the anchor to the clicked asset in either direction', () => {
    const order = ['a', 'b', 'c', 'd', 'e']
    expect(rangeIds(order, 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeIds(order, 'd', 'a')).toEqual(['a', 'b', 'c', 'd'])
    expect(rangeIds(order, null, 'c')).toEqual(['c'])
    expect(rangeIds(order, 'zz', 'c')).toEqual(['c'])
  })

  it('click selects one, Ctrl+click toggles, Shift+click selects a range from the active one', () => {
    const order = ['a', 'b', 'c', 'd']
    st().select('b')
    st().toggleSelect('d')
    expect(st().selectedIds).toEqual(['b', 'd'])
    expect(st().selectedId).toBe('d')
    st().toggleSelect('d')
    expect(st().selectedIds).toEqual(['b'])
    expect(st().selectedId).toBe('b')
    st().selectRange(order, 'd')
    expect(st().selectedIds).toEqual(['b', 'c', 'd'])
    st().select(null)
    expect(st().selectedIds).toEqual([])
  })

  it('removing an asset takes it out of the selection', () => {
    useLibraryStore.setState({ assets: [], selectedId: 'a', selectedIds: ['a', 'b'] })
    st().removeAsset('a')
    expect(st().selectedIds).toEqual(['b'])
    expect(st().selectedId).toBeNull()
  })
})
