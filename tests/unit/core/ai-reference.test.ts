import { describe, expect, it } from 'vitest'
import { addPrimitive, aiPromptOf, aiReferenceOf, importContent, sceneToContent, setAiReference, withAiReference } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { gc } from '@/core/project/scene-ops'
import { parseEngineLine, toGenerationEvent } from '@shared/ai/engine-protocol'

const image = { mime: 'image/png', data: new Uint8Array([137, 80, 78, 71]) }

function cubeContent() {
  const add = addPrimitive('cube', 'Cubo')
  return sceneToContent(add.apply(createProject().scene))
}

describe('AI reference image', () => {
  it('is kept with the generated model and found from any of its nodes', () => {
    const content = withAiReference(cubeContent(), image, 'Cofre (referencia de IA)')
    const scene = importContent(content, 'Cofre').apply(createProject().scene)
    const root = content.rootIds[0]!
    const tex = aiReferenceOf(scene, root)
    expect(tex?.name).toBe('Cofre (referencia de IA)')
    expect(Array.from(tex!.data)).toEqual(Array.from(image.data))
    // gc keeps a texture that only a node references.
    expect(gc(scene).textures[tex!.id]).toBeDefined()
  })

  it('travels with the model when it is copied as content (library, duplicate)', () => {
    const content = withAiReference(cubeContent(), image, 'ref')
    const scene = importContent(content, 'x').apply(createProject().scene)
    const copy = sceneToContent(scene)
    const copied = importContent(copy, 'y').apply(createProject().scene)
    expect(aiReferenceOf(copied, copy.rootIds[0]!)?.name).toBe('ref')
  })

  it('changes nothing without an image', () => {
    const content = cubeContent()
    expect(withAiReference(content, null, 'ref')).toBe(content)
  })

  it('arrives from the engine as an image event', () => {
    const msg = parseEngineLine(JSON.stringify({ type: 'image', jobId: 'j1', role: 'reference', mime: 'image/png', data: 'iVBORw==' }))
    const ev = toGenerationEvent(msg!)
    expect(ev?.type).toBe('image')
    if (ev?.type === 'image') expect(Array.from(ev.data)).toEqual([137, 80, 78, 71])
  })
})

describe('AI description and drawn reference', () => {
  it('keeps the description with the model, also without an image', () => {
    const content = withAiReference(cubeContent(), null, 'ref', 'a wooden chest')
    const scene = importContent(content, 'x').apply(createProject().scene)
    expect(aiPromptOf(scene, content.rootIds[0]!)).toBe('a wooden chest')
    expect(aiReferenceOf(scene, content.rootIds[0]!)).toBeNull()
  })

  it('stores a drawn reference on the model root, findable from its meshes', () => {
    const add = addPrimitive('cube', 'Cubo')
    const id = add.selectAfter![0]!
    const scene0 = add.apply(createProject().scene)
    const tex = { id: 'tex-ref', name: 'ref', mime: 'image/png', data: new Uint8Array([1, 2]) }
    const command = setAiReference(id, tex, 'dark wood')
    const scene = command.apply(scene0)
    expect(aiReferenceOf(scene, id)?.id).toBe('tex-ref')
    expect(aiPromptOf(scene, id)).toBe('dark wood')
    expect(gc(scene).textures['tex-ref']).toBeDefined()
  })
})
