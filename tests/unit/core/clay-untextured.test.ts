import { describe, expect, it } from 'vitest'
import { AI_CLAY_COLOR, addPrimitive, clayUntextured, sceneToContent } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'

function contentWith(baseColor: string, maps: Record<string, string> = {}) {
  const add = addPrimitive('cube', 'Cubo')
  const content = sceneToContent(add.apply(createProject().scene))
  return { ...content, materials: content.materials.map((m) => ({ ...m, baseColor, maps })) }
}

describe('clayUntextured', () => {
  it('gives plain white untextured materials the clay grey', () => {
    const out = clayUntextured(contentWith('#FFFFFF'))
    expect(out.materials.every((m) => m.baseColor === AI_CLAY_COLOR)).toBe(true)
  })

  it('keeps textured materials and materials with their own colour', () => {
    const textured = contentWith('#ffffff', { albedo: 'tex-1' })
    expect(clayUntextured(textured)).toBe(textured)
    const coloured = contentWith('#aa3322')
    expect(clayUntextured(coloured)).toBe(coloured)
  })
})
