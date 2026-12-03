import { describe, expect, it } from 'vitest'
import { createGroupNode, emptyScene } from '@/core/project/factory'
import { addNode } from '@/core/project/scene-ops'
import { emptySelection, invertSelection, pruneSelection, select, selectAll } from '@/core/selection/selection'

describe('selection', () => {
  it('replaces, adds and toggles', () => {
    let s = select(emptySelection, 'a')
    s = select(s, 'b', 'add')
    expect(s).toEqual({ ids: ['a', 'b'], activeId: 'b' })
    s = select(s, 'b', 'toggle')
    expect(s).toEqual({ ids: ['a'], activeId: 'a' })
    expect(select(s, null)).toEqual(emptySelection)
  })

  it('selects all, inverts and prunes', () => {
    const a = createGroupNode('A')
    const b = createGroupNode('B')
    const scene = addNode(addNode(emptyScene(), a), b)
    expect(selectAll(scene).ids).toEqual([a.id, b.id])
    expect(invertSelection({ ids: [a.id], activeId: a.id }, scene).ids).toEqual([b.id])
    const pruned = pruneSelection({ ids: [a.id, 'gone'], activeId: 'gone' }, scene)
    expect(pruned).toEqual({ ids: [a.id], activeId: a.id })
  })
})
