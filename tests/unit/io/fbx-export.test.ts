import * as THREE from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { describe, expect, it } from 'vitest'
import { writeFbx } from '@/io/exporters/fbx-writer'

function scene() {
  const root = new THREE.Group()
  const group = new THREE.Group()
  group.name = 'Parts'
  group.position.set(1, 0, 0)
  root.add(group)
  const red = new THREE.MeshStandardMaterial({ color: 0xff0000, name: 'Red' })
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3), red)
  box.name = 'Box'
  box.position.set(0, 1, 0)
  box.rotation.set(0.3, 0.5, 0.7)
  box.scale.set(2, 1, 1)
  group.add(box)
  return { root, box }
}

describe('FBX writer', () => {
  it('writes an ASCII FBX that three.js reads back with the same hierarchy, transform and geometry', () => {
    const { root, box } = scene()
    const text = writeFbx(root)
    expect(text.startsWith('; FBX 7.4.0 project file')).toBe(true)
    const loaded = new FBXLoader().parse(new TextEncoder().encode(text).buffer as ArrayBuffer, '')
    loaded.updateMatrixWorld(true)
    root.updateMatrixWorld(true)
    let mesh: THREE.Mesh | undefined
    loaded.traverse((o) => {
      if (o instanceof THREE.Mesh) mesh = o
    })
    expect(mesh?.name).toBe('Box')
    expect(mesh!.parent?.name).toBe('Parts')
    const g = mesh!.geometry as THREE.BufferGeometry
    expect(g.getAttribute('position').count).toBe(36) // 12 triangles, unindexed by the loader
    expect(g.getAttribute('normal')).toBeDefined()
    expect(g.getAttribute('uv')).toBeDefined()
    // Same world matrix (the loader applies the unit scale on the root: compare without it).
    const a = new THREE.Vector3(), b = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), sa = new THREE.Vector3(), sb = new THREE.Vector3()
    mesh!.matrix.decompose(a, qa, sa)
    box.matrix.decompose(b, qb, sb)
    expect(a.distanceTo(b)).toBeLessThan(1e-5)
    expect(Math.abs(qa.dot(qb))).toBeCloseTo(1, 5)
    expect(sa.distanceTo(sb)).toBeLessThan(1e-5)
    const mat = mesh!.material as THREE.MeshPhongMaterial
    expect(mat.name).toBe('Red')
    expect(mat.color.r).toBeCloseTo(1)
    expect(mat.color.g).toBeCloseTo(0)
  })

  it('keeps one material per triangle group on multi-material meshes', () => {
    const root = new THREE.Group()
    const geo = new THREE.BoxGeometry()
    const mats = [0, 1, 2, 3, 4, 5].map((i) => new THREE.MeshStandardMaterial({ name: `M${i}` }))
    root.add(new THREE.Mesh(geo, mats))
    const loaded = new FBXLoader().parse(new TextEncoder().encode(writeFbx(root)).buffer as ArrayBuffer, '')
    let mesh: THREE.Mesh | undefined
    loaded.traverse((o) => {
      if (o instanceof THREE.Mesh) mesh = o
    })
    expect(Array.isArray(mesh!.material)).toBe(true)
    expect((mesh!.material as THREE.Material[]).length).toBe(6)
    expect((mesh!.geometry as THREE.BufferGeometry).groups.length).toBe(6)
  })
})
