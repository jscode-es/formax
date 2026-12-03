import { describe, expect, it } from 'vitest'
import { addPrimitive } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { FormaxFormatError, parseProject, serializeProject } from '@/core/project/serialization'

describe('.formax serialization', () => {
  it('round-trips a project with meshes', () => {
    let project = createProject('Demo')
    project = { ...project, scene: addPrimitive('sphere', 'Esfera').apply(project.scene) }
    project = { ...project, scene: addPrimitive('cube', 'Cubo').apply(project.scene) }

    const bytes = serializeProject(project)
    const back = parseProject(bytes)

    expect(back.name).toBe('Demo')
    expect(Object.keys(back.scene.nodes)).toEqual(Object.keys(project.scene.nodes))
    for (const [id, mesh] of Object.entries(project.scene.meshes)) {
      const m = back.scene.meshes[id]!
      expect(Array.from(m.positions)).toEqual(Array.from(mesh.positions))
      expect(Array.from(m.indices)).toEqual(Array.from(mesh.indices))
      expect(Array.from(m.uvs!)).toEqual(Array.from(mesh.uvs!))
    }
  })

  it('works on a sub-view of a larger buffer (as from IPC)', () => {
    const project = { ...createProject('X'), scene: addPrimitive('cube', 'C').apply(createProject().scene) }
    const bytes = serializeProject(project)
    const big = new Uint8Array(bytes.byteLength + 3)
    big.set(bytes, 3)
    expect(parseProject(big.subarray(3)).scene.rootIds).toHaveLength(1)
  })

  it('rejects other files', () => {
    expect(() => parseProject(new TextEncoder().encode('hello world'))).toThrow(FormaxFormatError)
  })
})
