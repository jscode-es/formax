import * as THREE from 'three'
import type { PbrMaterial, Scene, SceneNode, SkinData, TextureAsset, TextureSlot } from '@/core/project/types'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import type { PointCloudData } from '@/geometry/points/point-cloud'
import { evaluateModifiers, type Modifier } from '@/geometry/modifiers'

/** userData key holding the document node id on every synced Object3D. */
export const NODE_ID = 'formaxNodeId'
/** Material property per PBR texture slot (height is shown as a bump map, see below). */
const SLOT_PROPERTY: Partial<Record<TextureSlot, 'map' | 'normalMap' | 'roughnessMap' | 'metalnessMap' | 'aoMap' | 'emissiveMap'>> = {
  albedo: 'map',
  normal: 'normalMap',
  roughness: 'roughnessMap',
  metallic: 'metalnessMap',
  ao: 'aoMap',
  emission: 'emissiveMap',
}
const COLOR_SLOTS = new Set<TextureSlot>(['albedo', 'emission'])

/** userData flag of the small editor-only shapes that make lights and cameras visible and clickable. */
export const EDITOR_PROXY = 'formaxProxy'

const proxyMaterials = {
  light: new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xf5d76e, wireframe: true }),
  camera: new THREE.MeshBasicMaterial({ toneMapped: false, color: 0x7ec8ef, wireframe: true }),
  // Bones draw over the mesh, like in other 3D tools.
  bone: new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xc9cbd6, wireframe: true, depthTest: false, transparent: true, opacity: 0.9 }),
}
const proxyGeometries = {
  light: new THREE.OctahedronGeometry(0.12),
  // A pyramid looking down -Z, like the camera.
  camera: new THREE.ConeGeometry(0.22, 0.32, 4, 1, true).rotateX(-Math.PI / 2).rotateZ(Math.PI / 4).translate(0, 0, -0.16),
  bone: unitBoneGeometry(),
}

/** Classic octahedral bone, 1 unit long along +Y (scaled by the bone length). */
function unitBoneGeometry(): THREE.BufferGeometry {
  const w = 0.1, at = 0.1
  const p = [
    [0, 0, 0], [w, at, w], [-w, at, w], [-w, at, -w], [w, at, -w], [0, 1, 0],
  ].flat()
  const idx = [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1, 5, 2, 1, 5, 3, 2, 5, 4, 3, 5, 1, 4]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  g.setIndex(idx)
  return g
}

/** Editor shape for a light or camera (picking walks up to the node; exporters drop it). */
function editorProxy(kind: 'light' | 'camera' | 'bone'): THREE.Mesh {
  const mesh = new THREE.Mesh(proxyGeometries[kind], proxyMaterials[kind])
  mesh.userData[EDITOR_PROXY] = true
  mesh.userData.formaxHelper = true // shading modes and outlines leave it alone
  return mesh
}

/** userData key with the real material (shading modes swap the displayed one). */
export const ORIGINAL_MATERIAL = 'formaxOriginalMaterial'

/**
 * Keeps a Three.js subtree in sync with the immutable document Scene.
 * Diffing is by reference: unchanged nodes / meshes / materials are skipped,
 * so updates are cheap thanks to the document's structural sharing.
 */
export class SceneSync {
  private objects = new Map<string, { node: SceneNode; object: THREE.Object3D }>()
  private geometries = new Map<MeshData, THREE.BufferGeometry>()
  private cloudGeometries = new Map<PointCloudData, THREE.BufferGeometry>()
  /** `colored`: the same material with vertex colours on, for meshes that have them (made on demand). */
  private materials = new Map<string, { source: PbrMaterial; material: THREE.MeshStandardMaterial; colored?: THREE.MeshStandardMaterial }>()
  /** Decoded textures per asset and colour space (colour maps are sRGB, data maps linear). */
  private textures = new Map<TextureAsset, { srgb?: THREE.Texture; linear?: THREE.Texture }>()
  private pending = new Set<Promise<void>>()
  /** Geometry with skin attributes per skin (the base geometry plus joints/weights). */
  private readonly skinned = new Map<SkinData, { base: MeshData; geo: THREE.BufferGeometry }>()
  private scene: Scene | null = null
  /** Evaluated (modified) meshes per base mesh, for the last modifier stack seen. */
  private evaluated = new WeakMap<MeshData, { modifiers: readonly Modifier[]; result: MeshData }>()
  /** Node shown without modifiers (mesh edit mode "cage"). */
  private bypassId: string | null = null

  private readonly root: THREE.Object3D

  constructor(root: THREE.Object3D) {
    this.root = root
  }

  /** Shows a node without its modifiers (edit mode) — null restores them. */
  setModifierBypass(id: string | null): void {
    if (id === this.bypassId) return
    const previous = this.bypassId
    this.bypassId = id
    const scene = this.scene
    if (!scene) return
    for (const nid of [previous, id]) {
      const entry = nid ? this.objects.get(nid) : undefined
      if (entry) this.apply(entry.node, entry.object, scene)
    }
  }

  private displayMesh(base: MeshData, nodeId: string, modifiers: readonly Modifier[] | undefined): MeshData {
    if (!modifiers?.length || nodeId === this.bypassId || !modifiers.some((m) => m.enabled)) return base
    const cached = this.evaluated.get(base)
    if (cached && cached.modifiers === modifiers) return cached.result
    const result = evaluateModifiers(base, modifiers)
    this.evaluated.set(base, { modifiers, result })
    return result
  }

  /** Puts an object back on its node's transform (after an animation pose stops covering it). */
  resetTransform(id: string): void {
    const node = this.scene?.nodes[id]
    const object = this.objects.get(id)?.object
    if (!node || !object) return
    object.position.fromArray(node.transform.position)
    object.rotation.set(...node.transform.rotation)
    object.scale.fromArray(node.transform.scale)
  }

  /** Every node's object (rectangle selection). */
  *entries(): IterableIterator<[string, THREE.Object3D]> {
    for (const [id, entry] of this.objects) yield [id, entry.object]
  }

  /** Object for a node id (for selection helpers, framing…). */
  objectFor(id: string): THREE.Object3D | undefined {
    return this.objects.get(id)?.object
  }

  update(scene: Scene): void {
    if (scene === this.scene) return
    this.scene = scene
    this.syncMaterials(scene)

    // Remove deleted nodes.
    for (const [id, entry] of this.objects) {
      if (!scene.nodes[id]) {
        entry.object.removeFromParent()
        this.disposeObject(entry.object)
        this.objects.delete(id)
      }
    }

    // Create / update.
    for (const node of Object.values(scene.nodes)) {
      const existing = this.objects.get(node.id)
      if (existing && existing.node === node) continue
      // A mesh that gains or loses its skin becomes a different three.js object type.
      const skinned = this.validSkin(node, scene) !== null
      const reuse = existing && existing.node.kind === node.kind && (node.kind !== 'mesh' || (existing.object instanceof THREE.SkinnedMesh) === skinned)
      const object = reuse ? existing.object : this.create(node, skinned)
      if (existing && existing.object !== object) {
        existing.object.removeFromParent()
        this.disposeObject(existing.object)
      }
      this.apply(node, object, scene)
      this.objects.set(node.id, { node, object })
    }

    // Hierarchy and order.
    const attach = (ids: readonly string[], parent: THREE.Object3D) => {
      ids.forEach((id) => {
        const obj = this.objects.get(id)?.object
        if (obj && obj.parent !== parent) parent.add(obj)
      })
    }
    attach(scene.rootIds, this.root)
    for (const node of Object.values(scene.nodes)) {
      const obj = this.objects.get(node.id)?.object
      if (obj && node.children.length) attach(node.children, obj)
    }

    this.bindSkins(scene)

    // Free GPU buffers of meshes (base or evaluated) no longer displayed.
    const live = new Set<MeshData>()
    for (const node of Object.values(scene.nodes)) {
      if (node.kind !== 'mesh') continue
      const base = scene.meshes[node.meshId]
      if (base) live.add(this.displayMesh(base, node.id, node.modifiers))
    }
    for (const [data, geo] of this.geometries) {
      if (!live.has(data)) {
        geo.dispose()
        this.geometries.delete(data)
      }
    }
    const liveClouds = new Set(Object.values(scene.pointClouds))
    for (const [data, geo] of this.cloudGeometries) {
      if (!liveClouds.has(data)) {
        geo.dispose()
        this.cloudGeometries.delete(data)
      }
    }
  }

  dispose(): void {
    for (const { object } of this.objects.values()) {
      object.removeFromParent()
      this.disposeObject(object)
    }
    this.objects.clear()
    for (const { material, colored } of this.materials.values()) {
      material.dispose()
      colored?.dispose()
    }
    this.materials.clear()
    for (const t of this.textures.values()) {
      t.srgb?.dispose()
      t.linear?.dispose()
    }
    this.textures.clear()
    for (const geo of this.geometries.values()) geo.dispose()
    this.geometries.clear()
    for (const { geo } of this.skinned.values()) geo.dispose()
    this.skinned.clear()
    for (const geo of this.cloudGeometries.values()) geo.dispose()
    this.cloudGeometries.clear()
    this.scene = null
  }

  private create(node: SceneNode, skinned = false): THREE.Object3D {
    switch (node.kind) {
      case 'mesh':
        return skinned ? new THREE.SkinnedMesh() : new THREE.Mesh()
      case 'points':
        // Own material per object (size / colours); screen-space size so scans of any scale stay readable.
        return new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ toneMapped: false, sizeAttenuation: false, color: 0xffffff }))
      case 'light': {
        const light = node.lightType === 'directional' ? new THREE.DirectionalLight() : node.lightType === 'spot' ? new THREE.SpotLight() : new THREE.PointLight()
        light.add(editorProxy('light'))
        return light
      }
      case 'camera': {
        const camera = new THREE.PerspectiveCamera(node.fov, 1, 0.1, 1000)
        camera.add(editorProxy('camera'))
        return camera
      }
      case 'group':
      case 'armature':
        return new THREE.Group()
      case 'bone': {
        // A real THREE.Bone, so skinned meshes can bind to it (B11.3).
        const bone = new THREE.Bone()
        const proxy = editorProxy('bone')
        proxy.userData.formaxBone = true
        bone.add(proxy)
        return bone
      }
    }
  }

  private apply(node: SceneNode, object: THREE.Object3D, scene: Scene): void {
    object.userData[NODE_ID] = node.id
    object.name = node.name
    object.visible = node.visible
    object.position.fromArray(node.transform.position)
    object.rotation.set(...node.transform.rotation)
    object.scale.fromArray(node.transform.scale)

    if (node.kind === 'mesh' && object instanceof THREE.Mesh) {
      const base = scene.meshes[node.meshId]
      const skin = this.validSkin(node, scene)
      // Skinned meshes deform the base mesh (modifiers would change the vertex count).
      if (base && skin && object instanceof THREE.SkinnedMesh) object.geometry = this.skinnedGeometryFor(base, skin)
      else if (base) object.geometry = this.geometryFor(this.displayMesh(base, node.id, node.modifiers))
      const entry = this.materials.get(node.materialId)
      // Vertex-painted meshes use a copy of the material that multiplies by their colours.
      const painted = !!(base?.colors && (object.geometry as THREE.BufferGeometry).getAttribute('color'))
      const material = entry && painted ? this.coloredMaterial(entry) : entry?.material
      if (material) {
        object.userData[ORIGINAL_MATERIAL] = material
        object.material = material
      }
    } else if (node.kind === 'points' && object instanceof THREE.Points) {
      const cloud = scene.pointClouds[node.pointsId]
      if (cloud) object.geometry = this.cloudGeometryFor(cloud)
      const material = object.userData[ORIGINAL_MATERIAL] as THREE.PointsMaterial | undefined ?? (object.material as THREE.PointsMaterial)
      object.userData[ORIGINAL_MATERIAL] = material
      material.size = node.pointSize * (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
      material.vertexColors = !!cloud?.colors
      material.color.set(cloud?.colors ? 0xffffff : 0xc9cbd6)
      material.needsUpdate = true
    } else if (node.kind === 'light' && object instanceof THREE.Light) {
      object.color.set(node.color)
      object.intensity = node.intensity
    } else if (node.kind === 'bone') {
      const proxy = object.children.find((c) => c.userData[EDITOR_PROXY])
      proxy?.scale.setScalar(Math.max(0.001, node.length))
      if (proxy) proxy.renderOrder = 998
    } else if (node.kind === 'camera' && object instanceof THREE.PerspectiveCamera) {
      object.fov = node.fov
      object.updateProjectionMatrix()
    }
  }

  /** The node's skin when it can be shown: weights match the mesh and every bone exists. */
  private validSkin(node: SceneNode, scene: Scene): SkinData | null {
    if (node.kind !== 'mesh' || !node.skinId) return null
    const skin = scene.skins?.[node.skinId]
    const base = scene.meshes[node.meshId]
    if (!skin || !base || skin.joints.length !== (base.positions.length / 3) * 4) return null
    return skin.bones.every((id) => scene.nodes[id]?.kind === 'bone') ? skin : null
  }

  private skinnedGeometryFor(base: MeshData, skin: SkinData): THREE.BufferGeometry {
    const cached = this.skinned.get(skin)
    if (cached && cached.base === base) return cached.geo
    cached?.geo.dispose()
    const geo = this.geometryFor(base).clone()
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(skin.joints), 4))
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skin.weights, 4))
    this.skinned.set(skin, { base, geo })
    return geo
  }

  /** Ties skinned meshes to the bone objects (again when the skin or the bones change). */
  private bindSkins(scene: Scene): void {
    const live = new Set<SkinData>()
    for (const node of Object.values(scene.nodes)) {
      const object = this.objects.get(node.id)?.object
      if (!(object instanceof THREE.SkinnedMesh)) continue
      const skin = this.validSkin(node, scene)
      if (!skin) continue
      live.add(skin)
      const bones = skin.bones.map((id) => this.objects.get(id)?.object)
      const prev = object.userData.formaxBones as THREE.Object3D[] | undefined
      if (object.userData.formaxSkin === skin && prev && prev.length === bones.length && prev.every((b, i) => b === bones[i])) continue
      if (!bones.every((b): b is THREE.Bone => b instanceof THREE.Bone)) continue
      const inverses = bones.map((_, i) => new THREE.Matrix4().fromArray(skin.inverseBind, i * 16))
      ;(object.skeleton as THREE.Skeleton | undefined)?.dispose()
      object.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4().fromArray(skin.bindMatrix))
      object.userData.formaxSkin = skin
      object.userData.formaxBones = bones
    }
    for (const [skin, entry] of this.skinned) {
      if (live.has(skin)) continue
      entry.geo.dispose()
      this.skinned.delete(skin)
    }
  }

  private geometryFor(data: MeshData): THREE.BufferGeometry {
    let geo = this.geometries.get(data)
    if (!geo) {
      geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
      if (data.normals) geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3))
      if (data.uvs) geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2))
      if (data.colors && data.colors.length === data.positions.length) geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3))
      geo.setIndex(new THREE.BufferAttribute(data.indices, 1))
      // Quad faces (B10.2) for the wireframe and the OBJ export.
      if (data.quads) geo.userData.quads = data.quads
      if (!data.normals) geo.computeVertexNormals()
      geo.computeBoundingSphere()
      this.geometries.set(data, geo)
    }
    return geo
  }

  private cloudGeometryFor(data: PointCloudData): THREE.BufferGeometry {
    let geo = this.cloudGeometries.get(data)
    if (!geo) {
      geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
      if (data.colors) geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3))
      if (data.normals) geo.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3))
      geo.computeBoundingSphere()
      geo.computeBoundingBox()
      this.cloudGeometries.set(data, geo)
    }
    return geo
  }

  private coloredMaterial(entry: { material: THREE.MeshStandardMaterial; colored?: THREE.MeshStandardMaterial }): THREE.MeshStandardMaterial {
    if (!entry.colored) {
      entry.colored = entry.material.clone()
      entry.colored.vertexColors = true
    }
    return entry.colored
  }

  private syncMaterials(scene: Scene): void {
    for (const [id, entry] of this.materials) {
      if (!scene.materials[id]) {
        entry.material.dispose()
        entry.colored?.dispose()
        this.materials.delete(id)
      }
    }
    for (const source of Object.values(scene.materials)) {
      const entry = this.materials.get(source.id)
      if (entry?.source === source) continue
      const material = entry?.material ?? new THREE.MeshStandardMaterial()
      material.color.set(source.baseColor)
      material.metalness = source.metallic
      material.roughness = source.roughness
      material.emissive.set(source.emissive)
      material.emissiveIntensity = source.emissiveIntensity
      for (const [slot, prop] of Object.entries(SLOT_PROPERTY) as [TextureSlot, NonNullable<(typeof SLOT_PROPERTY)[TextureSlot]>][]) {
        const asset = source.maps[slot] ? scene.textures[source.maps[slot]] : undefined
        material[prop] = asset ? this.textureFor(asset, COLOR_SLOTS.has(slot)) : null
      }
      // Without tangents three.js reads green along +v; glTF normal maps point it up the image (-v),
      // as GLTFLoader does for the same case.
      material.normalScale.set(1, -1)
      // Height: shown as a bump map, only without a normal map (both would add the same relief twice).
      const height = source.maps.height ? scene.textures[source.maps.height] : undefined
      material.bumpMap = height && !material.normalMap ? this.textureFor(height, false) : null
      // An emissive map only shows with a non-black emissive colour.
      if (material.emissiveMap && material.emissive.getHex() === 0) {
        material.emissive.set(0xffffff)
        if (!source.emissiveIntensity) material.emissiveIntensity = 1
      }
      material.needsUpdate = true
      // Keep the vertex-coloured copy in step (same maps, factors and texture objects).
      const colored = entry?.colored
      if (colored) {
        colored.copy(material)
        colored.vertexColors = true
        colored.needsUpdate = true
      }
      this.materials.set(source.id, { source, material, ...(colored ? { colored } : {}) })
    }
    // Free textures no material uses any more.
    const live = new Set(Object.values(scene.textures))
    for (const [asset, t] of this.textures) {
      if (live.has(asset)) continue
      t.srgb?.dispose()
      t.linear?.dispose()
      this.textures.delete(asset)
    }
  }

  /** Resolves once every texture requested so far is decoded (exporters wait for it). */
  async texturesReady(): Promise<void> {
    while (this.pending.size) await Promise.all([...this.pending])
  }

  private textureFor(asset: TextureAsset, srgb: boolean): THREE.Texture {
    const entry = this.textures.get(asset) ?? {}
    const key = srgb ? 'srgb' : 'linear'
    const cached = entry[key]
    if (cached) return cached
    const texture = new THREE.Texture()
    texture.name = asset.name
    texture.userData.formaxAsset = asset // exporters that embed the original file (FBX)
    texture.flipY = false // glTF UV convention (all imported / generated assets)
    texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    entry[key] = texture
    this.textures.set(asset, entry)
    // Decode off the main thread; without createImageBitmap (tests / Node) the map stays empty.
    if (typeof createImageBitmap === 'function') {
      const job = createImageBitmap(new Blob([asset.data.slice()], { type: asset.mime }), { imageOrientation: 'none' })
        .then((bitmap) => {
          texture.image = bitmap
          texture.needsUpdate = true
        })
        .catch(() => undefined)
        .finally(() => this.pending.delete(job))
      this.pending.add(job)
    }
    return texture
  }

  private disposeObject(object: THREE.Object3D): void {
    // Shared geometries and materials are cached and freed in update()/dispose().
    if (object instanceof THREE.Light) object.dispose()
    if (object instanceof THREE.SkinnedMesh) (object.skeleton as THREE.Skeleton | undefined)?.dispose()
    // Point objects own their material.
    if (object instanceof THREE.Points) (object.userData[ORIGINAL_MATERIAL] as THREE.Material | undefined ?? (object.material as THREE.Material)).dispose()
  }
}
