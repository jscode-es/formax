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

/** A 1×1 PNG (red). */
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))

const load = (text: string) => new FBXLoader().parse(new TextEncoder().encode(text).buffer as ArrayBuffer, '')

describe('FBX writer: textures, skins and animation', () => {
  it('embeds the colour map and flips V to FBX convention', () => {
    const root = new THREE.Group()
    const texture = new THREE.Texture()
    texture.userData.formaxAsset = { name: 'albedo', mime: 'image/png', data: PNG }
    const geo = new THREE.PlaneGeometry()
    root.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: texture })))
    const text = writeFbx(root)
    expect(text).toContain('Video::albedo.png')
    expect(text).toContain('"OP"')
    expect(text).toContain(btoa(String.fromCharCode(...PNG)))
    // PlaneGeometry's UVs are (0,1) (1,1) (0,0) (1,0): written with v flipped.
    expect(text).toContain('UV: *8 {\n\t\t\t\ta: 0,0,1,0,0,1,1,1')
  })

  it('writes the skeleton and weights so the mesh comes back skinned to the same bones', () => {
    const root = new THREE.Group()
    const hip = new THREE.Bone()
    hip.name = 'Hip'
    const knee = new THREE.Bone()
    knee.name = 'Knee'
    knee.position.set(0, -1, 0)
    hip.add(knee)
    const geo = new THREE.BoxGeometry(0.2, 2, 0.2, 1, 4, 1)
    geo.translate(0, -1, 0)
    const n = geo.getAttribute('position').count
    const idx = new Uint16Array(n * 4)
    const wgt = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) {
      const lower = geo.getAttribute('position').getY(i) < -1
      idx[i * 4] = lower ? 1 : 0
      wgt[i * 4] = 1
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4))
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wgt, 4))
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial())
    mesh.name = 'Leg'
    root.add(hip, mesh)
    root.updateMatrixWorld(true)
    mesh.bind(new THREE.Skeleton([hip, knee]))
    const loaded = load(writeFbx(root))
    let skinned: THREE.SkinnedMesh | undefined
    loaded.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) skinned = o
    })
    expect(skinned?.name).toBe('Leg')
    expect(skinned!.skeleton.bones.map((b) => b.name).sort()).toEqual(['Hip', 'Knee'])
    // Turn the knee: the lower vertices move, the upper ones stay.
    const knee2 = skinned!.skeleton.bones.find((b) => b.name === 'Knee')!
    knee2.rotation.z = Math.PI / 2
    loaded.updateMatrixWorld(true)
    const g = skinned!.geometry as THREE.BufferGeometry
    const p = new THREE.Vector3()
    let movedLower = 0, movedUpper = 0
    for (let i = 0; i < g.getAttribute('position').count; i++) {
      p.fromBufferAttribute(g.getAttribute('position'), i)
      const before = p.clone()
      skinned!.applyBoneTransform(i, p)
      const d = p.distanceTo(before)
      if (before.y < -1.01) movedLower = Math.max(movedLower, d)
      else if (before.y > -0.99) movedUpper = Math.max(movedUpper, d)
    }
    expect(movedLower).toBeGreaterThan(0.3)
    expect(movedUpper).toBeLessThan(1e-4)
  })

  it('writes one animation stack per clip', () => {
    const root = new THREE.Group()
    const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
    box.name = 'Box'
    root.add(box)
    const move = new THREE.AnimationClip('Move', 1, [new THREE.VectorKeyframeTrack(`${box.uuid}.position`, [0, 1], [0, 0, 0, 0, 2, 0])])
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2)
    const spin = new THREE.AnimationClip('Spin', 2, [new THREE.QuaternionKeyframeTrack(`${box.uuid}.quaternion`, [0, 2], [0, 0, 0, 1, q.x, q.y, q.z, q.w])])
    const loaded = load(writeFbx(root, [move, spin]))
    const clips = loaded.animations
    expect(clips.map((c) => c.name).sort()).toEqual(['Move', 'Spin'])
    const moveClip = clips.find((c) => c.name === 'Move')!
    expect(moveClip.duration).toBeCloseTo(1, 2)
    const pos = moveClip.tracks.find((t) => t.name.endsWith('.position'))!
    expect(pos.values[pos.values.length - 2]).toBeCloseTo(2)
    const rot = clips.find((c) => c.name === 'Spin')!.tracks.find((t) => t.name.endsWith('.quaternion'))!
    const end = new THREE.Quaternion().fromArray(rot.values, rot.values.length - 4)
    expect(Math.abs(end.dot(q))).toBeCloseTo(1, 4)
  })
})
