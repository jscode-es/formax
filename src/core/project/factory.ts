import type { CameraNode, GroupNode, LightNode, MeshNode, PbrMaterial, PointsNode, Project, Scene, Transform, Vec3 } from './types'

let counter = 0
/** Short, unique, sortable-ish id. */
export function newId(prefix: string): string {
  counter = (counter + 1) % 1_000_000
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export const identityTransform = (position: Vec3 = [0, 0, 0]): Transform => ({
  position,
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
})

export const emptyScene = (): Scene => ({ nodes: {}, rootIds: [], meshes: {}, pointClouds: {}, materials: {}, textures: {} })

export function createProject(name: string | null = null): Project {
  const now = new Date().toISOString()
  return { id: newId('prj'), name: name ?? '', version: 1, scene: emptyScene(), createdAt: now, updatedAt: now }
}

export function createTexture(name: string, mime: string, data: Uint8Array): import('./types').TextureAsset {
  return { id: newId('tex'), name, mime, data }
}

export function createMaterial(partial: Partial<PbrMaterial> = {}): PbrMaterial {
  return {
    id: newId('mat'),
    name: 'Material',
    baseColor: '#dedfe6',
    metallic: 0,
    roughness: 0.6,
    emissive: '#000000',
    emissiveIntensity: 0,
    maps: {},
    ...partial,
  }
}

const base = (name: string, transform?: Partial<Transform>) => ({
  id: newId('node'),
  name,
  parentId: null,
  children: [] as string[],
  transform: { ...identityTransform(), ...transform },
  visible: true,
})

export const createMeshNode = (name: string, meshId: string, materialId: string, transform?: Partial<Transform>): MeshNode => ({
  ...base(name, transform),
  kind: 'mesh',
  meshId,
  materialId,
})

/** Default point size (screen pixels). */
export const DEFAULT_POINT_SIZE = 2

export const createPointsNode = (name: string, pointsId: string, transform?: Partial<Transform>): PointsNode => ({
  ...base(name, transform),
  kind: 'points',
  pointsId,
  pointSize: DEFAULT_POINT_SIZE,
})

export const createGroupNode = (name: string, transform?: Partial<Transform>): GroupNode => ({ ...base(name, transform), kind: 'group' })

export const createLightNode = (
  name: string,
  lightType: LightNode['lightType'] = 'point',
  transform?: Partial<Transform>,
): LightNode => ({ ...base(name, transform), kind: 'light', lightType, color: '#ffffff', intensity: 1 })

export const createCameraNode = (name: string, transform?: Partial<Transform>): CameraNode => ({ ...base(name, transform), kind: 'camera', fov: 45 })

export const createArmatureNode = (name: string, transform?: Partial<Transform>): import('./types').ArmatureNode => ({ ...base(name, transform), kind: 'armature' })

export const createBoneNode = (name: string, length: number, transform?: Partial<Transform>): import('./types').BoneNode => ({
  ...base(name, transform),
  kind: 'bone',
  length,
})
