import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { importContent, sceneToContent } from '@/core/commands/scene-commands'
import { createMaterial, createMeshNode, createProject, createTexture } from '@/core/project/factory'
import { addNode, gc, putMaterial, putMesh, putTexture, removeNodes } from '@/core/project/scene-ops'
import { parseProject, serializeProject } from '@/core/project/serialization'
import { createPrimitive } from '@/geometry/primitives'
import { gltfTextureSource } from '@/io/importers/import-model'

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

function texturedScene() {
  const tex = createTexture('albedo', 'image/png', png)
  const mat = createMaterial({ maps: { albedo: tex.id, roughness: tex.id } })
  const node = createMeshNode('Box', 'm1', mat.id)
  const scene = addNode(putMaterial(putTexture(putMesh(createProject().scene, 'm1', createPrimitive('cube')), tex), mat), node)
  return { tex, mat, node, scene }
}

describe('textures in the document', () => {
  it('round-trips bytes through .formax', () => {
    const { tex, scene } = texturedScene()
    const back = parseProject(serializeProject({ ...createProject('p'), scene }))
    expect(Array.from(back.scene.textures[tex.id]!.data)).toEqual(Array.from(png))
    expect(back.scene.textures[tex.id]!.mime).toBe('image/png')
  })

  it('keeps used textures and drops orphans', () => {
    const { tex, node, scene } = texturedScene()
    expect(gc(scene).textures[tex.id]).toBe(tex)
    expect(removeNodes(scene, [node.id]).textures).toEqual({})
  })

  it('re-ids textures and material maps when inserting content', () => {
    const { tex, scene } = texturedScene()
    const content = sceneToContent(scene)
    const newTex = content.textures![0]!
    expect(newTex.id).not.toBe(tex.id)
    expect(content.materials[0]!.maps).toEqual({ albedo: newTex.id, roughness: newTex.id })
    const inserted = importContent(content, 'x').apply(createProject().scene)
    expect(inserted.textures[newTex.id]!.data).toBe(png)
  })
})

describe('glTF texture source', () => {
  it('returns the original embedded bytes without re-encoding', async () => {
    const texture = new THREE.Texture()
    const buffer = new Uint8Array([9, 8, 7]).buffer
    const source = gltfTextureSource({
      json: { textures: [{ source: 0 }], images: [{ bufferView: 3, mimeType: 'image/jpeg' }] },
      associations: new Map([[texture, { textures: 0 }]]),
      getDependency: async (_type, index) => (index === 3 ? buffer : new ArrayBuffer(0)),
    })
    const result = await source(texture)
    expect(result?.mime).toBe('image/jpeg')
    expect(Array.from(result!.data)).toEqual([9, 8, 7])
    expect(await source(new THREE.Texture())).toBeNull()
  })

  it('decodes data URIs', async () => {
    const texture = new THREE.Texture()
    const source = gltfTextureSource({
      json: { textures: [{ source: 0 }], images: [{ uri: `data:image/png;base64,${btoa('abc')}` }] },
      associations: new Map([[texture, { textures: 0 }]]),
      getDependency: async () => new ArrayBuffer(0),
    })
    expect(Array.from((await source(texture))!.data)).toEqual([97, 98, 99])
  })
})
