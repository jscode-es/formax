import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { addSkeleton, bindSkin, resetPose, unbindSkin } from '@/core/commands/rig-commands'
import { addPrimitive, setTransform } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { parseProject, serializeProject } from '@/core/project/serialization'
import { worldMatrix } from '@/core/project/world'
import { invert, transformPositions } from '@/geometry/mesh/transform'
import { computeSkinWeights } from '@/geometry/rig/weights'
import { SceneSync } from '@/engine/scene/scene-sync'

function rigged() {
  const cube = addPrimitive('cylinder', 'Brazo')
  let scene = cube.apply(createProject().scene)
  const meshId = cube.selectAfter![0]!
  const sk = addSkeleton('E', [
    { name: 'A', parent: null, head: [0, 0, 0], tail: [0, 0.5, 0] },
    { name: 'B', parent: 'A', head: [0, 0.5, 0], tail: [0, 1, 0] },
  ])
  scene = sk.apply(scene)
  const armId = sk.selectAfter![0]!
  const boneIds = Object.values(scene.nodes).filter((n) => n.kind === 'bone').map((n) => n.id)
  const node = scene.nodes[meshId]!
  const mesh = node.kind === 'mesh' ? scene.meshes[node.meshId]! : null!
  const world = worldMatrix(scene, meshId)
  const bones = boneIds.map((id) => {
    const m = worldMatrix(scene, id)
    return { m, head: [m[12]!, m[13]!, m[14]!] as [number, number, number], tail: [m[12]! + m[4]! * 0.5, m[13]! + m[5]! * 0.5, m[14]! + m[6]! * 0.5] as [number, number, number] }
  })
  const inverseBind = new Float32Array(bones.length * 16)
  bones.forEach((b, i) => inverseBind.set(invert(b.m)!, i * 16))
  const { joints, weights } = computeSkinWeights(transformPositions(mesh.positions, world), mesh.indices, bones)
  scene = bindSkin(meshId, { armatureId: armId, bones: boneIds, inverseBind, bindMatrix: Float32Array.from(world), joints, weights }, 'skin1').apply(scene)
  return { scene, meshId, armId, boneIds }
}

describe('skinning', () => {
  it('binds, saves and loads the skin with the project', () => {
    const { scene, meshId, boneIds } = rigged()
    expect(scene.nodes[meshId]!.kind === 'mesh' && (scene.nodes[meshId] as { skinId?: string }).skinId).toBe('skin1')
    expect(scene.nodes[boneIds[0]!]!.kind === 'bone' && (scene.nodes[boneIds[0]!] as { rest?: unknown }).rest).toBeDefined()
    const back = parseProject(serializeProject({ ...createProject(), scene }))
    const sk = back.scene.skins!.skin1!
    expect(sk.bones).toEqual(boneIds)
    expect(sk.joints).toBeInstanceOf(Uint32Array)
    expect(Array.from(sk.weights)).toEqual(Array.from(scene.skins!.skin1!.weights))
  })

  it('shows a skinned mesh that follows its bones, and back to rest', () => {
    const { scene, meshId, armId, boneIds } = rigged()
    const root = new THREE.Group()
    const sync = new SceneSync(root)
    sync.update(scene)
    const obj = sync.objectFor(meshId)
    expect(obj).toBeInstanceOf(THREE.SkinnedMesh)
    const skinned = obj as THREE.SkinnedMesh
    expect(skinned.skeleton.bones).toHaveLength(2)
    // A vertex at the top of the cylinder, before and after bending the upper bone.
    const pos = skinned.geometry.getAttribute('position')
    let top = 0
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > pos.getY(top)) top = i
    const at = () => {
      root.updateMatrixWorld(true)
      skinned.skeleton.update()
      return skinned.getVertexPosition(top, new THREE.Vector3()).applyMatrix4(skinned.matrixWorld)
    }
    const rest = at()
    const posed = setTransform(boneIds[1]!, { rotation: [0, 0, Math.PI / 2] }).apply(scene)
    sync.update(posed)
    const bent = at()
    expect(bent.distanceTo(rest)).toBeGreaterThan(0.2)
    sync.update(resetPose(armId).apply(posed))
    expect(at().distanceTo(rest)).toBeLessThan(1e-4)
    // Unbinding turns it back into a plain mesh.
    sync.update(unbindSkin([meshId]).apply(scene))
    expect(sync.objectFor(meshId)).not.toBeInstanceOf(THREE.SkinnedMesh)
    sync.dispose()
  })
})
