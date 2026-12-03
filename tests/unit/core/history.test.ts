import { describe, expect, it } from 'vitest'
import type { Command } from '@/core/commands/command'
import { createHistory, execute, HISTORY_LIMIT, MERGE_WINDOW_MS, redo, undo } from '@/core/history/history'
import { createGroupNode, createProject } from '@/core/project/factory'
import { addNode, setTransform } from '@/core/project/scene-ops'

const addGroup = (name: string): Command => {
  const node = createGroupNode(name)
  return { labelKey: 'test', apply: (s) => addNode(s, node) }
}

describe('history', () => {
  it('executes, undoes and redoes', () => {
    let h = createHistory(createProject())
    h = execute(h, addGroup('A'))
    h = execute(h, addGroup('B'))
    expect(h.present.scene.rootIds).toHaveLength(2)
    h = undo(h)
    expect(h.present.scene.rootIds).toHaveLength(1)
    h = undo(h)
    expect(h.present.scene.rootIds).toHaveLength(0)
    h = redo(redo(h))
    expect(h.present.scene.rootIds).toHaveLength(2)
  })

  it('ignores commands that change nothing', () => {
    const h = createHistory(createProject())
    expect(execute(h, { labelKey: 'noop', apply: (s) => s })).toBe(h)
  })

  it('clears redo after a new command', () => {
    let h = execute(createHistory(createProject()), addGroup('A'))
    h = undo(h)
    h = execute(h, addGroup('B'))
    expect(h.future).toHaveLength(0)
  })

  it('merges commands with the same mergeKey inside the window', () => {
    const node = createGroupNode('G')
    let h = execute(createHistory(createProject()), { labelKey: 'add', apply: (s) => addNode(s, node) }, 0)
    const move = (x: number): Command => ({ labelKey: 'move', mergeKey: `move:${node.id}`, apply: (s) => setTransform(s, node.id, { position: [x, 0, 0] }) })
    h = execute(h, move(1), 100)
    h = execute(h, move(2), 200)
    h = execute(h, move(3), 300)
    expect(h.past).toHaveLength(2) // add + one merged move
    h = undo(h)
    expect(h.present.scene.nodes[node.id]!.transform.position).toEqual([0, 0, 0])
    // Outside the window → new step.
    h = redo(h)
    h = execute(h, move(4), 300 + MERGE_WINDOW_MS + 1)
    expect(h.past).toHaveLength(3)
  })

  it('caps the number of steps', () => {
    let h = createHistory(createProject())
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) h = execute(h, addGroup(`G${i}`))
    expect(h.past).toHaveLength(HISTORY_LIMIT)
  })
})

describe('command groups', () => {
  it('collapses a whole group into one undo step, regardless of time', async () => {
    const { createHistory, execute, undo } = await import('@/core/history/history')
    const { addPrimitive } = await import('@/core/commands/scene-commands')
    const { createProject } = await import('@/core/project/factory')
    const group = { key: 'agent-1', labelKey: 'history.agent', labelParams: { agent: 'Claude' } }
    let h = createHistory(createProject())
    h = execute(h, { ...addPrimitive('cube', 'A'), group }, 0)
    h = execute(h, { ...addPrimitive('sphere', 'B'), group }, 60_000)
    h = execute(h, addPrimitive('cone', 'C'), 61_000)
    expect(h.past).toHaveLength(2)
    expect(h.past[0]!.labelKey).toBe('history.agent')
    expect(Object.keys(h.present.scene.nodes)).toHaveLength(3)
    h = undo(undo(h))
    expect(Object.keys(h.present.scene.nodes)).toHaveLength(0)
  })
})
