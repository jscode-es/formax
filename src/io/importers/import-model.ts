import * as THREE from 'three'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import type { ImportedContent } from '@/core/commands/scene-commands'
import { createGroupNode, createMaterial, createMeshNode, createPointsNode, newId } from '@/core/project/factory'
import type { PbrMaterial, SceneNode, Vec3 } from '@/core/project/types'
import type { MeshData } from '@/geometry/mesh/mesh-data'
import { assertPointCloud, parseTextPoints, type PointCloudData } from '@/geometry/points/point-cloud'

export const IMPORT_EXTENSIONS = ['glb', 'gltf', 'obj', 'stl', 'ply', 'fbx', 'xyz', 'pts', 'csv'] as const
/** Text point cloud formats (one point per line). */
const TEXT_POINT_EXTENSIONS = ['xyz', 'pts', 'csv'] as const
export type ImportExtension = (typeof IMPORT_EXTENSIONS)[number]

export class ImportError extends Error {}

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

/** Parses a model file into a Three.js object (geometry-only formats become a single mesh). */
async function parseToObject(bytes: Uint8Array, ext: ImportExtension): Promise<THREE.Object3D> {
  switch (ext) {
    case 'glb':
    case 'gltf': {
      const gltf = await new GLTFLoader().parseAsync(ext === 'gltf' ? new TextDecoder().decode(bytes) : toArrayBuffer(bytes), '')
      return gltf.scene
    }
    case 'obj':
      return new OBJLoader().parse(new TextDecoder().decode(bytes))
    case 'fbx':
      return new FBXLoader().parse(toArrayBuffer(bytes), '')
    case 'stl':
      return new THREE.Mesh(new STLLoader().parse(toArrayBuffer(bytes)), new THREE.MeshStandardMaterial())
    case 'ply': {
      const geo = new PLYLoader().parse(toArrayBuffer(bytes))
      // Scans / photogrammetry: a PLY without faces is a point cloud, not a mesh.
      if (plyFaceCount(bytes) === 0) return new THREE.Points(geo, new THREE.PointsMaterial({ vertexColors: geo.hasAttribute('color') }))
      return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: geo.hasAttribute('color') }))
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
  const index = geometry.getIndex()
  const indices = index ? Uint32Array.from(index.array as ArrayLike<number>) : Uint32Array.from({ length: pos.count }, (_, i) => i)
  return {
    positions: copy(pos, 3),
    ...(normal ? { normals: copy(normal, 3) } : {}),
    ...(uv ? { uvs: copy(uv, 2) } : {}),
    indices,
  }
}

function toPbr(material: THREE.Material | THREE.Material[], cache: Map<THREE.Material, PbrMaterial>): PbrMaterial {
  // Multi-material meshes: only the first material is kept for now (TODO B8.1: material slots).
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
  return pbr
}

const vec = (v: THREE.Vector3 | THREE.Euler): Vec3 => [v.x, v.y, v.z]

/**
 * Converts a model file into document content (meshes, materials, hierarchy).
 * Textures are not imported yet (TODO B8.1).
 */
export async function importModel(bytes: Uint8Array, fileName: string): Promise<ImportedContent> {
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

  const root = await parseToObject(bytes, ext)
  const nodes: SceneNode[] = []
  const meshes: Record<string, MeshData> = {}
  const pointClouds: Record<string, PointCloudData> = {}
  const materialCache = new Map<THREE.Material, PbrMaterial>()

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
      const data = toMeshData(object.geometry as THREE.BufferGeometry)
      if (data) {
        const meshId = newId('mesh')
        meshes[meshId] = data
        node = createMeshNode(name, meshId, toPbr(object.material, materialCache).id, transform)
      }
    } else if (object.children.length > 0 || isRoot) {
      // Lights / cameras / bones are skipped for now; groups keep the hierarchy.
      node = createGroupNode(name, transform)
    }

    if (node) {
      node = { ...node, parentId }
      nodes.push(node)
    }
    for (const child of object.children) visit(child, node?.id ?? parentId, false)
  }
  visit(root, null, true)

  if (Object.keys(meshes).length === 0 && Object.keys(pointClouds).length === 0) throw new ImportError(`No meshes found in ${fileName}`)

  // A root group with a single mesh child is just noise: import the mesh directly.
  let rootIds = nodes.filter((n) => n.parentId === null).map((n) => n.id)
  const children = nodes.filter((n) => n.parentId === rootIds[0])
  if (rootIds.length === 1 && nodes[0]?.kind === 'group' && children.length === 1 && (children[0]!.kind === 'mesh' || children[0]!.kind === 'points')) {
    const [group] = nodes
    const only = { ...children[0]!, parentId: null, name: group!.name }
    nodes.splice(0, nodes.length, only)
    rootIds = [only.id]
  }

  return { nodes, meshes, pointClouds, materials: [...materialCache.values()], rootIds }
}
