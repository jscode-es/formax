import type { MeshData } from '@/geometry/mesh/mesh-data'
import type { Modifier } from '@/geometry/modifiers'
import type { PointCloudData } from '@/geometry/points/point-cloud'

export type Vec3 = [number, number, number]

export interface Transform {
  position: Vec3
  /** Euler XYZ, radians. */
  rotation: Vec3
  scale: Vec3
}

export type TextureSlot = 'albedo' | 'normal' | 'roughness' | 'metallic' | 'ao' | 'height' | 'emission'

/** Encoded image (PNG/JPEG/WebP bytes) used by materials. Pure data: decoded by the engine. */
export interface TextureAsset {
  id: string
  name: string
  mime: string
  data: Uint8Array
}

export interface PbrMaterial {
  id: string
  name: string
  /** Hex colour, e.g. "#dedfe6". */
  baseColor: string
  metallic: number
  roughness: number
  emissive: string
  emissiveIntensity: number
  /** Texture asset ids per channel (filled by import / AI texturing / painting). */
  maps: Partial<Record<TextureSlot, string>>
  /**
   * Paint layers per channel (B8.2). `maps[slot]` always holds the flattened result, so
   * rendering and export never need the layers; these are kept to go on painting later.
   */
  paintLayers?: Partial<Record<TextureSlot, PaintLayerSet>>
}

export interface PaintLayerSet {
  /** Opaque base texture id. */
  base: string
  /** Bottom to top. */
  layers: PaintLayerDoc[]
}

export interface PaintLayerDoc {
  id: string
  name: string
  /** RGBA texture with alpha. */
  texture: string
  /** Grayscale mask texture (R channel; white shows). */
  mask?: string
  opacity: number
  visible: boolean
  blend: 'normal' | 'multiply' | 'add'
}

interface NodeBase {
  id: string
  name: string
  parentId: string | null
  children: string[]
  transform: Transform
  visible: boolean
  /** Texture id of the image an AI model was generated from: AI texturing paints with it. */
  aiReference?: string
  /** Description an AI model was generated from (or last textured with). */
  aiPrompt?: string
  /** Library asset this object came from (AI generation, import, library): AI texturing updates it. */
  libraryAssetId?: string
}

export interface MeshNode extends NodeBase {
  kind: 'mesh'
  meshId: string
  materialId: string
  /** Skin (bone weights) binding this mesh to an armature (B11.3). */
  skinId?: string
  /** Non-destructive modifier stack, evaluated for display and export. */
  modifiers?: Modifier[]
  /**
   * Mesh the material's textures were made for (AI texturing, texture transfer). Kept while the
   * node points at another mesh: the texture is then out of date and can be transferred from it.
   */
  textureMesh?: string
}

/** Point cloud object (imported scans, photogrammetry…). Not editable as a mesh. */
export interface PointsNode extends NodeBase {
  kind: 'points'
  pointsId: string
  /** Point size in screen pixels. */
  pointSize: number
}

export interface GroupNode extends NodeBase {
  kind: 'group'
}

export interface LightNode extends NodeBase {
  kind: 'light'
  lightType: 'directional' | 'point' | 'spot'
  color: string
  intensity: number
}

export interface CameraNode extends NodeBase {
  kind: 'camera'
  /** Vertical field of view, degrees. */
  fov: number
}

/** Skeleton root (B11): its bone nodes are its descendants. */
export interface ArmatureNode extends NodeBase {
  kind: 'armature'
}

/** One bone: starts at the node origin and points along local +Y for `length` units. */
export interface BoneNode extends NodeBase {
  kind: 'bone'
  length: number
  /** Local transform at bind time ("Reset pose" goes back to it). */
  rest?: Transform
  /** IK target (B11.3): the bone's joint follows node `targetId`, turning `chain` parent bones. */
  ik?: { targetId: string; chain: number }
}

export type SceneNode = MeshNode | PointsNode | GroupNode | LightNode | CameraNode | ArmatureNode | BoneNode
export type NodeKind = SceneNode['kind']

/**
 * Immutable scene. Every edit produces a new Scene that shares unchanged parts
 * (structural sharing), which is what makes undo/redo cheap.
 */
export interface Scene {
  nodes: Readonly<Record<string, SceneNode>>
  /** Top-level node ids, in order. */
  rootIds: readonly string[]
  meshes: Readonly<Record<string, MeshData>>
  pointClouds: Readonly<Record<string, PointCloudData>>
  materials: Readonly<Record<string, PbrMaterial>>
  /** Texture assets referenced by material maps. */
  textures: Readonly<Record<string, TextureAsset>>
  /** Keyframes of node transforms (B12). Absent in files saved before animation existed. */
  animation?: import('../animation/animation').AnimationData
  /** Bone weights of skinned meshes (B11.3), referenced by MeshNode.skinId. */
  skins?: Readonly<Record<string, SkinData>>
  /** 2D canvases of the Design 2D workspace (B15); their layers are PNG textures. */
  canvases?: Readonly<Record<string, Canvas2DDoc>>
  /** Environment map (B13.1): texture id of an equirectangular .hdr/.exr/image; absent = the built-in studio. */
  environmentMap?: string
  /** Active AI style (B6.7): id of a style in the library, applied to new generations. */
  aiStyleId?: string
}

export interface SkinData {
  armatureId: string
  /** Bone node ids; a joint index is a position in this list. */
  bones: string[]
  /** Inverse world matrix of each bone at bind time (16 floats per bone, column-major). */
  inverseBind: Float32Array
  /** World matrix of the mesh at bind time (16 floats). */
  bindMatrix: Float32Array
  /** 4 joint indices per vertex. */
  joints: Uint32Array
  /** 4 weights per vertex (sum 1). */
  weights: Float32Array
}

export interface Canvas2DDoc {
  id: string
  name: string
  width: number
  height: number
  /** Bottom to top. */
  layers: Canvas2DLayerDoc[]
}

export interface Canvas2DLayerDoc {
  id: string
  name: string
  /** RGBA PNG texture id (in scene.textures). */
  texture: string
  opacity: number
  visible: boolean
  blend: 'normal' | 'multiply' | 'add'
}

export interface Project {
  id: string
  name: string
  /** File format version. */
  version: 1
  scene: Scene
  createdAt: string
  updatedAt: string
  /** Timeline settings (B12), written on save; absent in older files. */
  timeline?: { fps: number; start: number; end: number }
}
