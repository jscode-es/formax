import { describe, expect, it } from 'vitest'
import { addPrimitive, addSiblingMesh, keepTexture, replaceNodeMesh, retextureMesh, setMaterialMaps } from '@/core/commands/scene-commands'
import { createProject, createTexture } from '@/core/project/factory'
import { textureOutOfDate } from '@/core/project/scene-ops'
import { nextAutoTransfer } from '@/lib/texture/auto-transfer'
import type { MeshNode, Scene } from '@/core/project/types'
import { createSphere } from '@/geometry/primitives'

const png = () => createTexture('albedo', 'image/png', new Uint8Array([137, 80, 78, 71]))

function texturedCube(): { scene: Scene; id: string } {
  let scene = addPrimitive('cube', 'Cubo').apply(createProject().scene)
  const id = Object.values(scene.nodes).find((n) => n.kind === 'mesh')!.id
  scene = setMaterialMaps(id, [{ slot: 'albedo', texture: png() }]).apply(scene)
  return { scene, id }
}

const node = (scene: Scene, id: string) => scene.nodes[id] as MeshNode

describe('out-of-date textures', () => {
  it('marks a textured mesh when its mesh is replaced and keeps the old mesh for the transfer', () => {
    const { scene, id } = texturedCube()
    const before = node(scene, id).meshId
    expect(textureOutOfDate(scene, id)).toBe(false)
    const remeshed = replaceNodeMesh(id, createSphere(0.5, 8, 4), 'history.remesh').apply(scene)
    expect(textureOutOfDate(remeshed, id)).toBe(true)
    expect(node(remeshed, id).textureMesh).toBe(before)
    expect(remeshed.meshes[before]).toBeDefined() // gc keeps it
    // A second change still points at the mesh the texture was made for.
    const again = replaceNodeMesh(id, createSphere(0.5, 6, 3)).apply(remeshed)
    expect(node(again, id).textureMesh).toBe(before)
  })

  it('lets a quad remesh of a textured model take its texture by transfer', () => {
    const { scene, id } = texturedCube()
    const withTexture = addSiblingMesh(id, createSphere(0.5, 8, 4), 'Cubo quads', 'quads', { inheritTexture: true }).apply(scene)
    expect(node(withTexture, 'quads').materialId).toBe(node(scene, id).materialId)
    expect(node(withTexture, 'quads').textureMesh).toBe(node(scene, id).meshId)
    expect(textureOutOfDate(withTexture, 'quads')).toBe(true)
    // Manual retopology keeps its plain cage material.
    const cage = addSiblingMesh(id, createSphere(0.5, 8, 4), 'Cubo retopo', 'cage').apply(scene)
    expect(node(cage, 'cage').materialId).not.toBe(node(scene, id).materialId)
    expect(textureOutOfDate(cage, 'cage')).toBe(false)
  })

  it('leaves untextured meshes alone', () => {
    const scene = addPrimitive('cube', 'Cubo').apply(createProject().scene)
    const id = Object.values(scene.nodes).find((n) => n.kind === 'mesh')!.id
    const next = replaceNodeMesh(id, createSphere(0.5, 8, 4)).apply(scene)
    expect(node(next, id).textureMesh).toBeUndefined()
    expect(textureOutOfDate(next, id)).toBe(false)
  })

  it('stops being out of date when kept, and the old mesh is collected', () => {
    const { scene, id } = texturedCube()
    const before = node(scene, id).meshId
    const remeshed = replaceNodeMesh(id, createSphere(0.5, 8, 4)).apply(scene)
    const kept = keepTexture(id).apply(remeshed)
    expect(textureOutOfDate(kept, id)).toBe(false)
    expect(kept.meshes[before]).toBeUndefined()
  })

  it('takes the transferred maps and the unwrapped mesh in one step', () => {
    const { scene, id } = texturedCube()
    const before = node(scene, id).meshId
    const remeshed = replaceNodeMesh(id, createSphere(0.5, 8, 4)).apply(scene)
    const unwrapped = createSphere(0.5, 8, 4)
    const tex = png()
    const done = retextureMesh(id, unwrapped, [{ slot: 'albedo', texture: tex }]).apply(remeshed)
    const n = node(done, id)
    expect(textureOutOfDate(done, id)).toBe(false)
    expect(n.textureMesh).toBe(n.meshId)
    expect(done.meshes[n.meshId]).toBe(unwrapped)
    expect(done.materials[n.materialId]!.maps.albedo).toBe(tex.id)
    expect(done.meshes[before]).toBeUndefined()
  })

  it('ignores changes that keep the surface and its UVs (seams, colours)', () => {
    const { scene, id } = texturedCube()
    const mesh = scene.meshes[node(scene, id).meshId]!
    const seams = replaceNodeMesh(id, { ...mesh, seams: new Uint32Array([0, 1]) }, 'history.seams').apply(scene)
    expect(node(seams, id).textureMesh).toBeDefined()
    expect(textureOutOfDate(seams, id)).toBe(false)
  })

  it('picks each out-of-date state once for the automatic transfer', () => {
    const { scene, id } = texturedCube()
    const remeshed = replaceNodeMesh(id, createSphere(0.5, 8, 4)).apply(scene)
    const tried = new Set<string>()
    const first = nextAutoTransfer(remeshed, tried)
    expect(first?.nodeId).toBe(id)
    tried.add(first!.key)
    // Same state again (e.g. after undoing the transfer): not picked twice.
    expect(nextAutoTransfer(remeshed, tried)).toBeNull()
    // A further change is a new state.
    expect(nextAutoTransfer(replaceNodeMesh(id, createSphere(0.5, 6, 3)).apply(remeshed), tried)?.nodeId).toBe(id)
    expect(nextAutoTransfer(scene, new Set())).toBeNull()
  })
})
