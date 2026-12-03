import { computeMeshVolume } from 'three-bvh-csg'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { addPrimitive, setTransform } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { booleanNodes } from '@/engine/csg/boolean'
import type { MeshData } from '@/geometry/mesh/mesh-data'

function twoCubes(offsetX: number) {
  const a = addPrimitive('cube', 'A')
  const b = addPrimitive('cube', 'B')
  let scene = b.apply(a.apply(createProject().scene))
  const bId = b.selectAfter![0]!
  scene = setTransform(bId, { position: [offsetX, 0.5, 0] }).apply(scene)
  return { scene, aId: a.selectAfter![0]!, bId }
}

const volume = (m: MeshData) => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3))
  g.setIndex(new THREE.BufferAttribute(m.indices, 1))
  return computeMeshVolume(g)
}

describe('booleanNodes', () => {
  it('union of two overlapping unit cubes has volume 1.5', () => {
    const { scene, aId, bId } = twoCubes(0.5)
    expect(volume(booleanNodes(scene, aId, [bId], 'union'))).toBeCloseTo(1.5, 2)
  })

  it('difference removes the overlap (0.5)', () => {
    const { scene, aId, bId } = twoCubes(0.5)
    expect(volume(booleanNodes(scene, aId, [bId], 'difference'))).toBeCloseTo(0.5, 2)
  })

  it('intersection keeps the overlap (0.5)', () => {
    const { scene, aId, bId } = twoCubes(0.5)
    expect(volume(booleanNodes(scene, aId, [bId], 'intersect'))).toBeCloseTo(0.5, 2)
  })

  it('result is in A local space (A transform is kept)', () => {
    const { scene, aId, bId } = twoCubes(0.5)
    const pos = booleanNodes(scene, aId, [bId], 'intersect').positions
    let minX = Infinity
    for (let i = 0; i < pos.length; i += 3) minX = Math.min(minX, pos[i]!)
    expect(minX).toBeCloseTo(0, 3) // overlap spans x 0..0.5 in A's space
  })
})
