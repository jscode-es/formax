import * as THREE from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import type { ImportedContent } from '@/core/commands/scene-commands'
import { createArmatureNode, createBoneNode, createCameraNode, createGroupNode, createLightNode, createMaterial, createMeshNode, createPointsNode, createTexture, newId } from '@/core/project/factory'
import type { PbrMaterial, SceneNode, SkinData, TextureAsset, TextureSlot, Vec3 } from '@/core/project/types'
import type { Keyframe } from '@/core/animation/animation'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { unwrapEuler } from '@/geometry/rig/quat'
import { assertPointCloud, parseTextPoints, type PointCloudData } from '@/geometry/points/point-cloud'

export const IMPORT_EXTENSIONS = ['glb', 'gltf', 'obj', 'stl', 'ply', 'fbx', 'xyz', 'pts', 'csv'] as const
/** Text point cloud formats (one point per line). */
const TEXT_POINT_EXTENSIONS = ['xyz', 'pts', 'csv'] as const
export type ImportExtension = (typeof IMPORT_EXTENSIONS)[number]

export class ImportError extends Error {}

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

type TextureSource = (texture: THREE.Texture) => Promise<{ data: Uint8Array; mime: string } | null>

interface GltfParserLike {
  json: { textures?: { source?: number; extensions?: Record<string, { source?: number }> }[]; images?: { bufferView?: number; mimeType?: string; uri?: string }[] }
  associations: Map<unknown, { textures?: number }>
  getDependency: (type: 'bufferView', index: number) => Promise<ArrayBuffer>
}

/** Original image bytes of a glTF texture (no re-encoding), via the loader's parser. */
export function gltfTextureSource(parser: GltfParserLike): TextureSource {
  return async (texture) => {
    const index = parser.associations.get(texture)?.textures
    if (index === undefined) return null
    const def = parser.json.textures?.[index]
    const source = def?.source ?? Object.values(def?.extensions ?? {}).find((e) => e.source !== undefined)?.source
    const image = source !== undefined ? parser.json.images?.[source] : undefined
    if (!image) return null
    if (image.bufferView !== undefined) {
      const buffer = await parser.getDependency('bufferView', image.bufferView)
      return { data: new Uint8Array(buffer.slice(0)), mime: image.mimeType ?? 'image/png' }
    }
    const m = image.uri && /^data:([^;]+);base64,(.*)$/.exec(image.uri)
    if (m) return { data: Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0)), mime: m[1]! }
    return null
  }
}

/** Fallback: encodes the decoded image as PNG (browser only). */
async function encodeTexture(texture: THREE.Texture): Promise<{ data: Uint8Array; mime: string } | null> {
  const image = texture.image as (CanvasImageSource & { width?: number; height?: number }) | undefined
  if (!image || !image.width || !image.height || typeof OffscreenCanvas === 'undefined') return null
  try {
    const canvas = new OffscreenCanvas(image.width, image.height)
    canvas.getContext('2d')!.drawImage(image, 0, 0)
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return { data: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' }
  } catch {
    return null
  }
}

/** Parses a model file into a Three.js object (geometry-only formats become a single mesh). */
/** v → 1 − v on every mesh (FBX/OBJ convention to glTF's). */
function flipUvs(root: THREE.Object3D): void {
  const done = new Set<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>()
  root.traverse((o) => {
    const uv = (o as THREE.Mesh).geometry?.getAttribute?.('uv') as THREE.BufferAttribute | undefined
    if (!uv || done.has(uv)) return
    done.add(uv)
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
  })
}

/** True when a glTF/GLB names the Draco extension (searched in its JSON, at the start of the file). */
export function usesDraco(bytes: Uint8Array): boolean {
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 1 << 20)))
  return head.includes('KHR_draco_mesh_compression')
}

async function parseToObject(bytes: Uint8Array, ext: ImportExtension): Promise<{ root: THREE.Object3D; textureSource?: TextureSource; animations?: THREE.AnimationClip[] }> {
  switch (ext) {
    case 'glb':
    case 'gltf': {
      const loader = new GLTFLoader()
      // Draco-compressed files (ours with Export › Draco, or from other tools): the decoder (wasm)
      // is served from /draco/ (copied from three's libs). Only in the app: it needs a Worker.
      const draco = usesDraco(bytes) && typeof Worker !== 'undefined' ? new DRACOLoader().setDecoderPath('/draco/') : null
      if (draco) loader.setDRACOLoader(draco)
      try {
        const gltf = await loader.parseAsync(ext === 'gltf' ? new TextDecoder().decode(bytes) : toArrayBuffer(bytes), '')
        return { root: gltf.scene, textureSource: gltfTextureSource(gltf.parser as unknown as GltfParserLike), animations: gltf.animations }
      } finally {
        draco?.dispose()
      }
    }
    case 'obj': {
      const root = new OBJLoader().parse(new TextDecoder().decode(bytes))
      flipUvs(root) // OBJ UVs start at the image's bottom-left, like FBX
      return { root }
    }
    case 'fbx': {
      const root = new FBXLoader().parse(toArrayBuffer(bytes), '')
      // FBX stores its unit as centimetres per unit (1 = cm, the 3ds Max / Maya default; 100 = m).
      // ForMax works in metres: scale so a 180 cm character is 1.8 units tall.
      const cmPerUnit = Number(root.userData.unitScaleFactor ?? 1)
      const toMetres = (Number.isFinite(cmPerUnit) && cmPerUnit > 0 ? cmPerUnit : 1) / 100
      if (Math.abs(toMetres - 1) > 1e-9) {
        root.scale.multiplyScalar(toMetres)
        root.position.multiplyScalar(toMetres)
      }
      // FBX UVs start at the image's bottom-left; ours follow glTF (top-left), like the textures.
      flipUvs(root)
      return { root, animations: root.animations }
    }
    case 'stl':
      return { root: new THREE.Mesh(new STLLoader().parse(toArrayBuffer(bytes)), new THREE.MeshStandardMaterial()) }
    case 'ply': {
      const geo = new PLYLoader().parse(toArrayBuffer(bytes))
      // Scans / photogrammetry: a PLY without faces is a point cloud, not a mesh.
      if (plyFaceCount(bytes) === 0) return { root: new THREE.Points(geo, new THREE.PointsMaterial({ vertexColors: geo.hasAttribute('color') })) }
      return { root: new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: geo.hasAttribute('color') })) }
    }
    case 'xyz':
    case 'pts':
    case 'csv':
      throw new ImportError('text point formats are parsed directly')
  }
}

/** Number of faces declared in a PLY header (0 when the element is missing). */
export function plyFaceCount(bytes: Uint8Array): number {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.byteLength, 8192)))
  const end = head.indexOf('end_header')
  const header = end >= 0 ? head.slice(0, end) : head
  const m = /^element\s+face\s+(\d+)/m.exec(header)
  return m ? Number(m[1]) : 0
}

function toPointCloud(geometry: THREE.BufferGeometry): PointCloudData | null {
  const pos = geometry.getAttribute('position')
  if (!pos || pos.count === 0) return null
  const copy = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
    const out = new Float32Array(attr.count * 3)
    for (let i = 0; i < attr.count; i++) {
      out[i * 3] = attr.getX(i)
      out[i * 3 + 1] = attr.getY(i)
      out[i * 3 + 2] = attr.getZ(i)
    }
    return out
  }
  const color = geometry.getAttribute('color')
  const normal = geometry.getAttribute('normal')
  return { positions: copy(pos), ...(color ? { colors: copy(color) } : {}), ...(normal ? { normals: copy(normal) } : {}) }
}

function toMeshData(geometry: THREE.BufferGeometry): MeshData | null {
  const pos = geometry.getAttribute('position')
  if (!pos || pos.count === 0) return null
  const copy = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number) => {
    const out = new Float32Array(attr.count * size)
    for (let i = 0; i < attr.count; i++) {
      out[i * size] = attr.getX(i)
      if (size > 1) out[i * size + 1] = attr.getY(i)
      if (size > 2) out[i * size + 2] = attr.getZ(i)
    }
    return out
  }
  const normal = geometry.getAttribute('normal')
  const uv = geometry.getAttribute('uv')
  // Vertex colours (glTF COLOR_0, PLY, OBJ with colours): kept as linear RGB.
  const color = geometry.getAttribute('color')
  const index = geometry.getIndex()
  const indices = index ? Uint32Array.from(index.array as ArrayLike<number>) : Uint32Array.from({ length: pos.count }, (_, i) => i)
  return {
    positions: copy(pos, 3),
    ...(normal ? { normals: copy(normal, 3) } : {}),
    ...(uv ? { uvs: copy(uv, 2) } : {}),
    ...(color && color.itemSize >= 3 ? { colors: copy(color, 3) } : {}),
    indices,
  }
}

const MAP_SLOTS: [TextureSlot, string][] = [
  ['albedo', 'map'],
  ['normal', 'normalMap'],
  ['roughness', 'roughnessMap'],
  ['metallic', 'metalnessMap'],
  ['ao', 'aoMap'],
  ['emission', 'emissiveMap'],
]

/** Maps found on imported materials, resolved to texture assets after the scene walk. */
type MapRequest = { material: PbrMaterial; slot: TextureSlot; texture: THREE.Texture }

/**
 * The triangles of one material group (index range of the original geometry), with only the
 * vertices they use. Used to split multi-material meshes into one object per material.
 */
export function subMesh(data: MeshData, start: number, count: number): MeshData | null {
  const end = Math.min(data.indices.length, start + count)
  if (end - start < 3) return null
  const order = usedVertices(data.indices, start, count)
  const remap = new Map<number, number>()
  order.forEach((v, i) => remap.set(v, i))
  const indices = new Uint32Array(end - start)
  for (let i = start; i < end; i++) indices[i - start] = remap.get(data.indices[i]!)!
  const pick = (src: Float32Array | undefined, size: number) => {
    if (!src) return undefined
    const out = new Float32Array(remap.size * size)
    for (const [from, to] of remap) for (let k = 0; k < size; k++) out[to * size + k] = src[from * size + k]!
    return out
  }
  const normals = pick(data.normals, 3)
  const uvs = pick(data.uvs, 2)
  const colors = pick(data.colors, 3)
  return { positions: pick(data.positions, 3)!, indices, ...(normals ? { normals } : {}), ...(uvs ? { uvs } : {}), ...(colors ? { colors } : {}) }
}

/** Vertices used by an index range, in order of first use (the vertex order of `subMesh`). */
export function usedVertices(indices: ArrayLike<number>, start: number, count: number): number[] {
  const end = Math.min(indices.length, start + count)
  const seen = new Set<number>()
  const out: number[] = []
  for (let i = start; i < end; i++) {
    const v = indices[i]!
    if (!seen.has(v)) {
      seen.add(v)
      out.push(v)
    }
  }
  return out
}

/**
 * Joints and weights of a skinned geometry (4 per vertex), optionally only for `vertices` (a
 * subMesh vertex order). Weights are normalised; a vertex without weights follows joint 0.
 */
export function skinAttributes(geometry: THREE.BufferGeometry, vertices?: readonly number[]): { joints: Uint32Array; weights: Float32Array } | null {
  const index = geometry.getAttribute('skinIndex')
  const weight = geometry.getAttribute('skinWeight')
  if (!index || !weight) return null
  const list = vertices ?? Array.from({ length: index.count }, (_, i) => i)
  const joints = new Uint32Array(list.length * 4)
  const weights = new Float32Array(list.length * 4)
  list.forEach((v, i) => {
    let sum = 0
    for (let k = 0; k < 4; k++) {
      joints[i * 4 + k] = index.getComponent(v, k)
      const w = Math.max(0, weight.getComponent(v, k))
      weights[i * 4 + k] = w
      sum += w
    }
    if (sum > 0) for (let k = 0; k < 4; k++) weights[i * 4 + k] = weights[i * 4 + k]! / sum
    else weights[i * 4] = 1
  })
  return { joints, weights }
}

function toPbr(material: THREE.Material | THREE.Material[], cache: Map<THREE.Material, PbrMaterial>, maps: MapRequest[]): PbrMaterial {
  // Multi-material meshes are split per material before this (see importModel); arrays here are a fallback.
  const m = Array.isArray(material) ? material[0]! : material
  const cached = cache.get(m)
  if (cached) return cached
  const anyM = m as THREE.Material & {
    color?: THREE.Color
    metalness?: number
    roughness?: number
    emissive?: THREE.Color
    emissiveIntensity?: number
    shininess?: number
  }
  const pbr = createMaterial({
    name: m.name || 'Material',
    baseColor: anyM.color ? `#${anyM.color.getHexString()}` : '#dedfe6',
    metallic: anyM.metalness ?? 0,
    // Phong/Lambert (OBJ/FBX) have no roughness: derive it from shininess.
    roughness: anyM.roughness ?? (anyM.shininess !== undefined ? Math.max(0.05, 1 - Math.min(anyM.shininess, 100) / 100) : 0.6),
    emissive: anyM.emissive ? `#${anyM.emissive.getHexString()}` : '#000000',
    emissiveIntensity: anyM.emissive && anyM.emissive.getHex() !== 0 ? (anyM.emissiveIntensity ?? 1) : 0,
  })
  cache.set(m, pbr)
  const props = m as unknown as Record<string, unknown>
  for (const [slot, prop] of MAP_SLOTS) {
    const texture = props[prop]
    if (texture instanceof THREE.Texture) maps.push({ material: pbr, slot, texture })
  }
  return pbr
}

/** Turns the collected maps into texture assets (one asset per source image). */
async function resolveMaps(requests: MapRequest[], source: TextureSource | undefined, baseName: string): Promise<TextureAsset[]> {
  const byTexture = new Map<THREE.Texture, Promise<TextureAsset | null>>()
  const byImage = new Map<unknown, Promise<TextureAsset | null>>()
  const assets: TextureAsset[] = []
  for (const req of requests) {
    let job = byTexture.get(req.texture)
    if (!job) {
      // Clones of the same image (glTF texture transforms) share one asset.
      job = byImage.get(req.texture.image) ?? (async () => {
        const encoded = (await source?.(req.texture).catch(() => null)) ?? (await encodeTexture(req.texture))
        if (!encoded) return null
        const asset = createTexture(req.texture.name || `${baseName} ${req.slot}`, encoded.mime, encoded.data)
        assets.push(asset)
        return asset
      })()
      byTexture.set(req.texture, job)
      if (req.texture.image) byImage.set(req.texture.image, job)
    }
    const asset = await job
    if (asset) req.material.maps = { ...req.material.maps, [req.slot]: asset.id }
  }
  return assets
}

const vec = (v: THREE.Vector3 | THREE.Euler): Vec3 => [v.x, v.y, v.z]

/**
 * Converts a model file into document content (meshes, point clouds, materials with
 * their textures, hierarchy).
 */
/** Timeline the file's animations are sampled on (keys from `start`, one per frame at `fps`). */
export interface ImportTimeline {
  fps: number
  start: number
}

export async function importModel(bytes: Uint8Array, fileName: string, timeline: ImportTimeline = { fps: 24, start: 1 }): Promise<ImportedContent> {
  const ext = fileName.split('.').pop()?.toLowerCase() as ImportExtension | undefined
  if (!ext || !IMPORT_EXTENSIONS.includes(ext)) throw new ImportError(`Unsupported format: ${fileName}`)

  const baseName = fileName.replace(/\.[^.]+$/, '')
  if ((TEXT_POINT_EXTENSIONS as readonly string[]).includes(ext)) {
    let cloud: PointCloudData
    try {
      cloud = parseTextPoints(new TextDecoder().decode(bytes))
    } catch {
      throw new ImportError(`No points found in ${fileName}`)
    }
    const pointsId = newId('pts')
    const node = createPointsNode(baseName, pointsId)
    return { nodes: [node], meshes: {}, pointClouds: { [pointsId]: cloud }, materials: [], rootIds: [node.id] }
  }

  const { root, textureSource, animations = [] } = await parseToObject(bytes, ext)
  const objectIds = new Map<THREE.Object3D, string>()
  const mapRequests: MapRequest[] = []
  const nodes: SceneNode[] = []
  const meshes: Record<string, MeshData> = {}
  const pointClouds: Record<string, PointCloudData> = {}
  const materialCache = new Map<THREE.Material, PbrMaterial>()
  // Skeletons (B11): bone objects → bone node ids, the armature of each bone, and the skinned
  // meshes to bind once every bone has a node.
  const boneIds = new Map<THREE.Object3D, string>()
  const boneArmature = new Map<string, string>()
  const pendingSkins: { mesh: THREE.SkinnedMesh; nodeId: string; vertices?: number[] }[] = []
  const skins: Record<string, SkinData> = {}

  const visit = (object: THREE.Object3D, parentId: string | null, isRoot: boolean) => {
    const transform = { position: vec(object.position), rotation: vec(object.rotation), scale: vec(object.scale) }
    const name = object.name || (isRoot ? baseName : object.type)
    let node: SceneNode | null = null

    if (object instanceof THREE.Points) {
      const cloud = toPointCloud(object.geometry as THREE.BufferGeometry)
      if (cloud) {
        assertPointCloud(cloud)
        const pointsId = newId('pts')
        pointClouds[pointsId] = cloud
        node = createPointsNode(name, pointsId, transform)
      }
    } else if (object instanceof THREE.Mesh) {
      const geometry = object.geometry as THREE.BufferGeometry
      const data = toMeshData(geometry)
      const materials = Array.isArray(object.material) ? object.material : null
      if (data && materials && geometry.groups.length > 1) {
        // One material per group: a group node with one mesh per material, so none is lost.
        node = createGroupNode(name, transform)
        const groupNode = { ...node, parentId }
        nodes.push(groupNode)
        objectIds.set(object, groupNode.id)
        geometry.groups.forEach((g, i) => {
          const part = subMesh(data, g.start, g.count)
          const mat = materials[g.materialIndex ?? 0] ?? materials[0]!
          if (!part) return
          const meshId = newId('mesh')
          meshes[meshId] = part
          const partNode = { ...createMeshNode(mat.name || `${name} ${i + 1}`, meshId, toPbr(mat, materialCache, mapRequests).id), parentId: groupNode.id }
          nodes.push(partNode)
          if (object instanceof THREE.SkinnedMesh) pendingSkins.push({ mesh: object, nodeId: partNode.id, vertices: usedVertices(data.indices, g.start, g.count) })
        })
        for (const child of object.children) visit(child, groupNode.id, false)
        return
      }
      if (data) {
        const meshId = newId('mesh')
        meshes[meshId] = data
        node = createMeshNode(name, meshId, toPbr(object.material, materialCache, mapRequests).id, transform)
        if (object instanceof THREE.SkinnedMesh) pendingSkins.push({ mesh: object, nodeId: node.id })
      }
    } else if (object instanceof THREE.DirectionalLight || object instanceof THREE.PointLight || object instanceof THREE.SpotLight) {
      const type = object instanceof THREE.DirectionalLight ? 'directional' : object instanceof THREE.SpotLight ? 'spot' : 'point'
      node = { ...createLightNode(object.name || name, type, transform), color: `#${object.color.getHexString()}`, intensity: object.intensity }
    } else if (object instanceof THREE.PerspectiveCamera) {
      node = { ...createCameraNode(object.name || name, transform), fov: object.fov }
    } else if (object instanceof THREE.Bone) {
      // The first bone of a chain hangs from a new armature node, so the rig tools find it.
      let parent = parentId
      if (!(object.parent instanceof THREE.Bone)) {
        const armature = { ...createArmatureNode(`${name} rig`), parentId }
        nodes.push(armature)
        parent = armature.id
      }
      const firstChild = object.children.find((c) => c instanceof THREE.Bone)
      const parentLength = parentId ? (nodes.find((n) => n.id === parentId && n.kind === 'bone') as { length?: number } | undefined)?.length : undefined
      const length = firstChild ? firstChild.position.length() : (parentLength ?? 0.1) * 0.6
      const bone = { ...createBoneNode(name, length > 1e-6 ? length : 0.1, transform), rest: transform, parentId: parent }
      nodes.push(bone)
      boneIds.set(object, bone.id)
      objectIds.set(object, bone.id)
      boneArmature.set(bone.id, parent && boneArmature.has(parent) ? boneArmature.get(parent)! : parent!)
      for (const child of object.children) visit(child, bone.id, false)
      return
    } else if (object.children.length > 0 || isRoot) {
      node = createGroupNode(name, transform)
    }

    if (node) {
      node = { ...node, parentId }
      nodes.push(node)
      objectIds.set(object, node.id)
    }
    for (const child of object.children) visit(child, node?.id ?? parentId, false)
  }
  visit(root, null, true)

  for (const { mesh, nodeId, vertices } of pendingSkins) {
    const bones = mesh.skeleton?.bones ?? []
    const ids = bones.map((b) => boneIds.get(b))
    const attrs = skinAttributes(mesh.geometry as THREE.BufferGeometry, vertices)
    if (!attrs || !bones.length || ids.some((id) => !id)) continue
    const inverseBind = new Float32Array(bones.length * 16)
    mesh.skeleton.boneInverses.forEach((m, i) => inverseBind.set(m.elements, i * 16))
    const skinId = newId('skin')
    skins[skinId] = {
      armatureId: boneArmature.get(ids[0]!)!,
      bones: ids as string[],
      inverseBind,
      bindMatrix: Float32Array.from(mesh.bindMatrix.elements),
      ...attrs,
    }
    const at = nodes.findIndex((n) => n.id === nodeId)
    if (at >= 0) nodes[at] = { ...nodes[at]!, skinId } as SceneNode
  }

  if (Object.keys(meshes).length === 0 && Object.keys(pointClouds).length === 0) throw new ImportError(`No meshes found in ${fileName}`)

  // After the skins (they read the bind pose): sampling moves the objects.
  const animation = sampleAnimations(root, animations, objectIds, timeline)

  // A root group with a single mesh child is just noise: import the mesh directly.
  let rootIds = nodes.filter((n) => n.parentId === null).map((n) => n.id)
  const children = nodes.filter((n) => n.parentId === rootIds[0])
  if (rootIds.length === 1 && nodes[0]?.kind === 'group' && children.length === 1 && (children[0]!.kind === 'mesh' || children[0]!.kind === 'points')) {
    const [group] = nodes
    // Keep the group's transform (e.g. the FBX unit scale) by composing it into the child's.
    const m = (t: { position: [number, number, number]; rotation: [number, number, number]; scale: [number, number, number] }) =>
      new THREE.Matrix4().compose(new THREE.Vector3(...t.position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rotation)), new THREE.Vector3(...t.scale))
    const composed = m(group!.transform).multiply(m(children[0]!.transform))
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3()
    composed.decompose(p, q, s)
    const e = new THREE.Euler().setFromQuaternion(q)
    const transform = { position: p.toArray() as [number, number, number], rotation: [e.x, e.y, e.z] as [number, number, number], scale: s.toArray() as [number, number, number] }
    const only = { ...children[0]!, parentId: null, name: group!.name, transform }
    nodes.splice(0, nodes.length, only)
    rootIds = [only.id]
  }

  const textures = await resolveMaps(mapRequests, textureSource, baseName)
  return { nodes, meshes, pointClouds, materials: [...materialCache.values()], textures, rootIds, ...(Object.keys(skins).length ? { skins } : {}), ...(animation ? { animation } : {}) }
}

/**
 * The file's animations as keyframe clips (B12): every node a clip moves gets one linear key per
 * timeline frame for each property it animates (position, rotation as Euler XYZ, scale).
 * Nodes are found through the three.js objects they came from.
 */
export function sampleAnimations(
  root: THREE.Object3D,
  clips: readonly THREE.AnimationClip[],
  objectIds: ReadonlyMap<THREE.Object3D, string>,
  timeline: ImportTimeline,
): NonNullable<ImportedContent['animation']> | null {
  const fps = Math.max(1, timeline.fps)
  const out: NonNullable<ImportedContent['animation']>['clips'] = []
  let lastFrame = timeline.start
  for (const clip of clips) {
    if (!(clip.duration > 0) || !clip.tracks.length) continue
    // Which object each track moves, and which of its properties.
    const targets = new Map<THREE.Object3D, Set<'position' | 'rotation' | 'scale'>>()
    for (const track of clip.tracks) {
      const parsed = THREE.PropertyBinding.parseTrackName(track.name)
      const object = THREE.PropertyBinding.findNode(root, parsed.nodeName) as THREE.Object3D | null
      const prop = parsed.propertyName === 'quaternion' ? 'rotation' : parsed.propertyName
      if (!object || !objectIds.has(object) || (prop !== 'position' && prop !== 'rotation' && prop !== 'scale')) continue
      if (!targets.has(object)) targets.set(object, new Set())
      targets.get(object)!.add(prop)
    }
    if (!targets.size) continue
    const mixer = new THREE.AnimationMixer(root)
    const action = mixer.clipAction(clip)
    action.setLoop(THREE.LoopOnce, 1)
    action.clampWhenFinished = true
    action.play()
    const total = Math.max(1, Math.round(clip.duration * fps))
    const keys = new Map<string, Partial<Record<'position' | 'rotation' | 'scale', Keyframe[]>>>()
    const e = new THREE.Euler()
    for (let f = 0; f <= total; f++) {
      mixer.setTime(Math.min(clip.duration, f / fps))
      for (const [object, props] of targets) {
        const id = objectIds.get(object)!
        const tracks = keys.get(id) ?? {}
        keys.set(id, tracks)
        for (const prop of props) {
          let value: Vec3
          if (prop === 'rotation') {
            e.setFromQuaternion(object.quaternion, 'XYZ')
            const prev = tracks.rotation?.[tracks.rotation.length - 1]?.value ?? null
            value = unwrapEuler([e.x, e.y, e.z], prev)
          } else value = object[prop].toArray() as Vec3
          ;(tracks[prop] ??= []).push({ frame: timeline.start + f, value, interp: 'linear', easing: 'auto' })
        }
      }
    }
    mixer.stopAllAction()
    mixer.uncacheRoot(root)
    lastFrame = Math.max(lastFrame, timeline.start + total)
    out.push({ id: newId('clip'), name: clip.name || `Animation ${out.length + 1}`, tracks: Object.fromEntries(keys) })
  }
  return out.length ? { clips: out, lastFrame } : null
}
