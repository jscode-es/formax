import type { AssistantContext, Suggestion } from './types'

/** Triangle count above which a mesh is heavy for real-time use. */
export const HEAVY_MESH = 200_000

/**
 * Pure: contextual suggestions for the current scene, most relevant first.
 * Each one explains the situation and offers one-click actions.
 */
export function suggestions(ctx: AssistantContext): Suggestion[] {
  const out: Suggestion[] = []
  const sel = ctx.selection

  if (ctx.objects === 0) {
    out.push({
      id: 'emptyScene',
      level: 'tip',
      titleKey: 'assistant.s.emptyScene.title',
      bodyKey: 'assistant.s.emptyScene.body',
      actions: [
        { command: 'workspace:ai', labelKey: 'assistant.a.generateAi' },
        { command: 'add.mesh.cube', labelKey: 'assistant.a.addCube' },
        { command: 'io.import', labelKey: 'assistant.a.import' },
      ],
    })
  }

  if (ctx.workspace === 'ai' && ctx.shapeModelReady === false) {
    out.push({ id: 'noShapeModel', level: 'warn', titleKey: 'assistant.s.noShapeModel.title', bodyKey: 'assistant.s.noShapeModel.body', actions: [{ command: 'ai.models', labelKey: 'assistant.a.models' }] })
  }

  if (sel?.kind === 'mesh') {
    const tris = sel.triangles ?? 0
    if (tris > HEAVY_MESH) {
      out.push({
        id: 'heavyMesh',
        level: 'warn',
        titleKey: 'assistant.s.heavyMesh.title',
        bodyKey: 'assistant.s.heavyMesh.body',
        params: { name: sel.name, count: Math.round(tris) },
        actions: [{ command: 'workspace:retopology', labelKey: 'assistant.a.optimize' }],
      })
    }
    if (!sel.hasUvs) {
      out.push({
        id: 'noUvs',
        level: 'tip',
        titleKey: 'assistant.s.noUvs.title',
        bodyKey: 'assistant.s.noUvs.body',
        params: { name: sel.name },
        actions: [
          { command: 'uv-textures.smartUnwrap', labelKey: 'assistant.a.unwrap' },
          { command: 'workspace:uv-textures', labelKey: 'assistant.a.openUv' },
        ],
      })
    }
    if (!sel.hasTexture) {
      out.push({
        id: 'noTexture',
        level: 'tip',
        titleKey: 'assistant.s.noTexture.title',
        bodyKey: 'assistant.s.noTexture.body',
        params: { name: sel.name },
        actions: [ctx.textureModelReady === false ? { command: 'ai.models', labelKey: 'assistant.a.models' } : { command: 'ai.texture', labelKey: 'assistant.a.textureAi' }],
      })
    }
    if ((sel.modifiers ?? 0) > 0 && ctx.workspace === 'export') {
      out.push({ id: 'modifiersOnExport', level: 'tip', titleKey: 'assistant.s.modifiers.title', bodyKey: 'assistant.s.modifiers.body', params: { count: sel.modifiers ?? 0 }, actions: [] })
    }
  }

  if (sel?.kind === 'points') {
    out.push({
      id: 'pointCloud',
      level: 'tip',
      titleKey: 'assistant.s.pointCloud.title',
      bodyKey: sel.hasColors ? 'assistant.s.pointCloud.bodyColor' : 'assistant.s.pointCloud.body',
      params: { name: sel.name, count: sel.points ?? 0 },
      actions: [],
    })
  }

  if (ctx.workspace === 'print-3d' && sel?.kind === 'mesh') {
    out.push({ id: 'printChecks', level: 'tip', titleKey: 'assistant.s.print.title', bodyKey: 'assistant.s.print.body', actions: [{ command: 'print-3d.runChecks', labelKey: 'assistant.a.runChecks' }] })
  }

  if (ctx.dirty && ctx.objects > 0) {
    out.push({ id: 'unsaved', level: 'tip', titleKey: 'assistant.s.unsaved.title', bodyKey: 'assistant.s.unsaved.body', actions: [{ command: 'project.save', labelKey: 'assistant.a.save' }] })
  }

  // Warnings first, then tips (stable within each group).
  return [...out.filter((s) => s.level === 'warn'), ...out.filter((s) => s.level === 'tip')]
}
