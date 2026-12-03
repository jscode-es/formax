import { describe, expect, it } from 'vitest'
import { buildContext } from '@/ai/assistant/context'
import { matchIntents, normalize, replyTo } from '@/ai/assistant/intents'
import { HEAVY_MESH, suggestions } from '@/ai/assistant/rules'
import type { AssistantContext } from '@/ai/assistant/types'
import { addPrimitive } from '@/core/commands/scene-commands'
import { createPointsNode, createProject } from '@/core/project/factory'
import { addNode, putPointCloud } from '@/core/project/scene-ops'

const ctx = (p: Partial<AssistantContext> = {}): AssistantContext => ({
  workspace: 'modeling',
  objects: 1,
  triangles: 12,
  points: 0,
  selection: null,
  dirty: false,
  shapeModelReady: true,
  textureModelReady: true,
  ...p,
})
const mesh = (p: Partial<NonNullable<AssistantContext['selection']>> = {}) => ({ id: 'n', kind: 'mesh' as const, name: 'Cubo', triangles: 12, hasUvs: true, hasTexture: true, modifiers: 0, ...p })
const commands = (text: string, c = ctx()) => matchIntents(text, c).map((a) => a.command)
const ids = (c: AssistantContext) => suggestions(c).map((s) => s.id)

describe('assistant context', () => {
  it('describes the selected mesh and point cloud', () => {
    const cmd = addPrimitive('cube', 'Cubo')
    let scene = cmd.apply(createProject().scene)
    const meshId = Object.keys(scene.nodes)[0]!
    const c = buildContext({ scene, activeId: meshId, workspace: 'modeling', dirty: true, shapeModelReady: null, textureModelReady: null })
    expect(c.selection).toMatchObject({ kind: 'mesh', triangles: 12, hasUvs: true, hasTexture: false })
    const pts = createPointsNode('Scan', 'p1')
    scene = addNode(putPointCloud(scene, 'p1', { positions: new Float32Array(9) }), pts)
    expect(buildContext({ scene, activeId: pts.id, workspace: 'modeling', dirty: false, shapeModelReady: null, textureModelReady: null })).toMatchObject({
      points: 3,
      selection: { kind: 'points', points: 3, hasColors: false },
    })
  })
})

describe('assistant suggestions', () => {
  it('guides an empty scene', () => {
    expect(ids(ctx({ objects: 0, triangles: 0 }))).toContain('emptyScene')
  })
  it('flags heavy meshes first, then missing UVs and texture', () => {
    const list = ids(ctx({ selection: mesh({ triangles: HEAVY_MESH + 1, hasUvs: false, hasTexture: false }) }))
    expect(list[0]).toBe('heavyMesh')
    expect(list).toEqual(expect.arrayContaining(['noUvs', 'noTexture']))
  })
  it('offers to install the texture model when it is missing', () => {
    const s = suggestions(ctx({ selection: mesh({ hasTexture: false }), textureModelReady: false })).find((x) => x.id === 'noTexture')
    expect(s?.actions[0]?.command).toBe('ai.models')
  })
  it('reminds to save and explains point clouds', () => {
    expect(ids(ctx({ dirty: true }))).toContain('unsaved')
    expect(ids(ctx({ selection: { id: 'p', kind: 'points', name: 'Scan', points: 10 } }))).toContain('pointCloud')
  })
  it('stays quiet for a clean, finished mesh', () => {
    expect(ids(ctx({ selection: mesh() }))).toEqual([])
  })
})

describe('assistant intents', () => {
  it('normalises accents and case', () => {
    expect(normalize('  ¡Añade UNA Esfera! ')).toBe(' anade una esfera ')
  })
  it('understands Spanish and English instructions', () => {
    expect(commands('añade una esfera')).toEqual(['add.mesh.sphere'])
    expect(commands('add a cube')).toEqual(['add.mesh.cube'])
    expect(commands('exporta para Unreal')[0]).toBe('export.profile:unreal')
    expect(commands('ve a escultura')).toContain('workspace:sculpt')
    expect(commands('deshacer')).toEqual(['edit.undo'])
  })
  it('only offers selection commands when something is selected', () => {
    expect(commands('texturiza esto')).toEqual([])
    expect(commands('texturiza esto', ctx({ selection: mesh() }))).toEqual(['ai.texture'])
    expect(commands('borra esto', ctx({ selection: mesh() }))).toEqual(['edit.delete'])
  })
  it('does not match stems inside other words', () => {
    expect(commands('abre el origen')).not.toContain('workspace:rigging')
  })
  it('replies with help when nothing matches', () => {
    expect(replyTo('qué tiempo hace', ctx())).toEqual({ textKey: 'assistant.r.unknown', actions: [] })
    expect(replyTo('importa un modelo', ctx()).actions[0]?.command).toBe('io.import')
  })
})

describe('assistant and UVs', () => {
  it('offers automatic unwrapping for meshes without UVs', () => {
    const s = suggestions(ctx({ selection: mesh({ hasUvs: false }) })).find((x) => x.id === 'noUvs')
    expect(s?.actions[0]?.command).toBe('uv-textures.smartUnwrap')
    expect(commands('despliega las uv', ctx({ selection: mesh() }))).toContain('uv-textures.smartUnwrap')
  })
})
