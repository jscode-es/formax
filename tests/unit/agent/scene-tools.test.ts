import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@kivora/nextjs', () => ({ toast: { info: () => {}, error: () => {}, success: () => {} } }))
import { createProject } from '@/core/project/factory'
import { createHistory } from '@/core/history/history'
import { SCENE_TOOLS, toolByName } from '@/lib/agent/scene-tools'
import { useDocumentStore } from '@/stores/document-store'

const run = async (name: string, args: unknown) => {
  const res = await toolByName(name)!.run(args)
  const first = res.content[0]
  return { ...res, json: first?.type === 'text' ? safeJson(first.text) : null }
}
const safeJson = (s: string) => {
  try {
    return JSON.parse(s)
  } catch {
    return s
  }
}

beforeEach(() => {
  const p = createProject()
  useDocumentStore.setState({ history: createHistory(p), selection: { ids: [], activeId: null }, saved: p, group: null })
})

describe('scene tools for agents', () => {
  it('exposes valid MCP tool definitions with unique names', () => {
    const names = SCENE_TOOLS.map((t) => t.name)
    expect(new Set(names).size).toBe(names.length)
    for (const t of SCENE_TOOLS) expect(t.inputSchema.type).toBe('object')
  })

  it('adds and transforms objects (degrees in, radians stored)', async () => {
    const added = await run('add_primitive', { kind: 'cube', name: 'Mesa', position: [1, 2, 3], rotation_deg: [0, 90, 0], color: '#ff0000' })
    expect(added.isError).toBeFalsy()
    const id = added.json.id as string
    const n = useDocumentStore.getState().history.present.scene.nodes[id]!
    expect(n.transform.position).toEqual([1, 2, 3])
    expect(n.transform.rotation[1]).toBeCloseTo(Math.PI / 2)
    const scene = await run('get_scene', {})
    expect(scene.json.objects[0]).toMatchObject({ id, name: 'Mesa', rotation_deg: [0, 90, 0], material: { color: '#ff0000' } })
  })

  it('edits faces chosen by direction (extrude, inset, delete, bevel) and keeps quads', async () => {
    const id = (await run('add_primitive', { kind: 'cube', name: 'Caja' })).json.id as string
    const mesh = () => {
      const s = useDocumentStore.getState().history.present.scene
      return s.meshes[(s.nodes[id] as { meshId: string }).meshId]!
    }
    const up = await run('edit_mesh', { id, operation: 'extrude', direction: [0, 1, 0], amount: 0.5 })
    expect(up.isError).toBeFalsy()
    expect(up.json.faces_changed).toBe(1)
    expect(up.json.triangles).toBe(12 + 8) // the top moved up, four new side quads
    expect(mesh().quads?.filter((q) => q === 1).length).toBe(10) // every face is a quad
    expect((await run('edit_mesh', { id, operation: 'inset', direction: [0, 1, 0], amount: 0.3 })).isError).toBeFalsy()
    expect((await run('edit_mesh', { id, operation: 'bevel', amount: 0.02 })).isError).toBeFalsy()
    expect((await run('edit_mesh', { id, operation: 'extrude', direction: [0, 1, 0], angle_deg: 0.001, amount: 1 })).json.faces_changed).toBeGreaterThan(0)
    expect((await run('edit_mesh', { id, operation: 'delete', direction: [0, -1, 0], angle_deg: 1 })).isError).toBeFalsy()
    expect((await run('edit_mesh', { id: 'missing', operation: 'delete' })).isError).toBe(true)
  })

  it('creates meshes from agent geometry (polygons triangulated)', async () => {
    const res = await run('create_mesh', { name: 'Quad', vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], faces: [[0, 1, 2, 3]] })
    expect(res.json.triangles).toBe(2)
    expect((await run('create_mesh', { name: 'Bad', vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], faces: [[0, 1, 7]] })).isError).toBe(true)
  })

  it('rejects invalid arguments and unknown ids with helpful errors', async () => {
    const bad = await run('add_primitive', { kind: 'teapot' })
    expect(bad.isError).toBe(true)
    const missing = await run('set_transform', { id: 'nope', position: [0, 0, 0] })
    expect(missing.isError).toBe(true)
    expect(String(missing.json)).toContain('get_scene')
  })

  it('groups a whole agent session into one undo step', async () => {
    useDocumentStore.getState().setGroup({ key: 's1', labelKey: 'history.agent', labelParams: { agent: 'Claude' } })
    await run('add_primitive', { kind: 'cube' })
    await run('add_primitive', { kind: 'sphere' })
    useDocumentStore.getState().setGroup(null)
    const { history } = useDocumentStore.getState()
    expect(history.past).toHaveLength(1)
    useDocumentStore.getState().undo()
    expect(Object.keys(useDocumentStore.getState().history.present.scene.nodes)).toHaveLength(0)
  })
})
