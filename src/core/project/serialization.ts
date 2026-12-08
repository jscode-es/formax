import type { MeshData } from '@/geometry/mesh/mesh-data'
import type { PointCloudData } from '@/geometry/points/point-cloud'
import type { Project, Scene } from './types'

/**
 * .formax file format (v1) — little-endian binary container:
 *
 *   magic   "FMX1"            4 bytes
 *   jsonLen uint32            4 bytes
 *   json    UTF-8 (padded to 4 bytes)
 *   binary  typed-array data (each view aligned to 4 bytes)
 *
 * The JSON is the Project with every MeshData replaced by buffer views
 * ({ b: offset, n: length, t: "f32" | "u32" }), so large meshes stay binary.
 */
const MAGIC = 'FMX1'
export const FORMAX_EXTENSION = 'formax'

type ViewType = 'f32' | 'u32' | 'u8'
interface BufferView {
  b: number
  n: number
  t: ViewType
}
interface SerializedMesh {
  positions: BufferView
  normals?: BufferView
  uvs?: BufferView
  colors?: BufferView
  seams?: BufferView
  polygroups?: BufferView
  quads?: BufferView
  indices: BufferView
}

interface SerializedPoints {
  positions: BufferView
  colors?: BufferView
  normals?: BufferView
}

interface SerializedSkin {
  armatureId: string
  bones: string[]
  inverseBind: BufferView
  bindMatrix: BufferView
  joints: BufferView
  weights: BufferView
}

const pad4 = (n: number) => (n + 3) & ~3

export function serializeProject(project: Project): Uint8Array {
  const chunks: Uint8Array[] = []
  let offset = 0
  const view = (arr: Float32Array | Uint32Array | Uint8Array): BufferView => {
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)
    const v: BufferView = { b: offset, n: arr.length, t: arr instanceof Float32Array ? 'f32' : arr instanceof Uint32Array ? 'u32' : 'u8' }
    chunks.push(bytes)
    offset += bytes.byteLength
    const padding = pad4(offset) - offset
    if (padding) {
      chunks.push(new Uint8Array(padding))
      offset += padding
    }
    return v
  }

  const meshes: Record<string, SerializedMesh> = {}
  for (const [id, m] of Object.entries(project.scene.meshes)) {
    meshes[id] = {
      positions: view(m.positions),
      ...(m.normals ? { normals: view(m.normals) } : {}),
      ...(m.uvs ? { uvs: view(m.uvs) } : {}),
      ...(m.colors ? { colors: view(m.colors) } : {}),
      ...(m.seams ? { seams: view(m.seams) } : {}),
      ...(m.polygroups && m.polygroups.length * 3 === m.indices.length ? { polygroups: view(m.polygroups) } : {}),
      ...(m.quads && m.quads.length * 3 === m.indices.length ? { quads: view(m.quads) } : {}),
      indices: view(m.indices),
    }
  }

  const pointClouds: Record<string, SerializedPoints> = {}
  for (const [id, c] of Object.entries(project.scene.pointClouds ?? {})) {
    pointClouds[id] = {
      positions: view(c.positions),
      ...(c.colors ? { colors: view(c.colors) } : {}),
      ...(c.normals ? { normals: view(c.normals) } : {}),
    }
  }

  const textures: Record<string, Omit<import('./types').TextureAsset, 'data'> & { data: BufferView }> = {}
  for (const [id, tx] of Object.entries(project.scene.textures ?? {})) textures[id] = { ...tx, data: view(tx.data) }

  const skins: Record<string, SerializedSkin> = {}
  for (const [id, sk] of Object.entries(project.scene.skins ?? {})) {
    skins[id] = { armatureId: sk.armatureId, bones: sk.bones, inverseBind: view(sk.inverseBind), bindMatrix: view(sk.bindMatrix), joints: view(sk.joints), weights: view(sk.weights) }
  }

  const json = JSON.stringify({ ...project, scene: { ...project.scene, meshes, pointClouds, textures, skins } })
  const jsonBytes = new TextEncoder().encode(json)
  const jsonLen = pad4(jsonBytes.byteLength)

  const out = new Uint8Array(8 + jsonLen + offset)
  out.set(new TextEncoder().encode(MAGIC), 0)
  new DataView(out.buffer).setUint32(4, jsonLen, true)
  out.set(jsonBytes, 8)
  out.fill(0x20, 8 + jsonBytes.byteLength, 8 + jsonLen) // pad JSON with spaces
  let p = 8 + jsonLen
  for (const c of chunks) {
    out.set(c, p)
    p += c.byteLength
  }
  return out
}

export class FormaxFormatError extends Error {}

/** Project id from a .formax file's header only (cheap: no meshes or textures decoded); null if not a project. */
export function readProjectId(bytes: Uint8Array): string | null {
  try {
    if (bytes.byteLength < 8 || new TextDecoder().decode(bytes.subarray(0, 4)) !== MAGIC) return null
    const jsonLen = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true)
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + jsonLen))) as { id?: unknown }
    return typeof head.id === 'string' ? head.id : null
  } catch {
    return null
  }
}

export function parseProject(bytes: Uint8Array): Project {
  if (bytes.byteLength < 8 || new TextDecoder().decode(bytes.subarray(0, 4)) !== MAGIC) {
    throw new FormaxFormatError('Not a .formax file')
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const jsonLen = dv.getUint32(4, true)
  if (8 + jsonLen > bytes.byteLength) throw new FormaxFormatError('Truncated file')
  const parsed = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + jsonLen))) as Project & {
    scene: Omit<Scene, 'meshes' | 'pointClouds' | 'textures'> & {
      meshes: Record<string, SerializedMesh>
      pointClouds?: Record<string, SerializedPoints>
      textures?: Record<string, Omit<import('./types').TextureAsset, 'data'> & { data: BufferView }>
      skins?: Record<string, SerializedSkin>
    }
  }
  if (parsed.version !== 1) throw new FormaxFormatError(`Unsupported version ${String(parsed.version)}`)

  const binStart = 8 + jsonLen
  // Copy the binary section so typed arrays are aligned and independent of the input buffer.
  const bin = bytes.slice(binStart)
  const read = (v: BufferView): Float32Array | Uint32Array | Uint8Array => {
    const end = v.b + v.n * (v.t === 'u8' ? 1 : 4)
    if (end > bin.byteLength) throw new FormaxFormatError('Buffer view out of range')
    if (v.t === 'u8') return new Uint8Array(bin.buffer, v.b, v.n)
    return v.t === 'f32' ? new Float32Array(bin.buffer, v.b, v.n) : new Uint32Array(bin.buffer, v.b, v.n)
  }

  const meshes: Record<string, MeshData> = {}
  for (const [id, m] of Object.entries(parsed.scene.meshes)) {
    meshes[id] = {
      positions: read(m.positions) as Float32Array,
      ...(m.normals ? { normals: read(m.normals) as Float32Array } : {}),
      ...(m.uvs ? { uvs: read(m.uvs) as Float32Array } : {}),
      ...(m.colors ? { colors: read(m.colors) as Float32Array } : {}),
      ...(m.seams ? { seams: read(m.seams) as Uint32Array } : {}),
      ...(m.polygroups ? { polygroups: read(m.polygroups) as Uint32Array } : {}),
      ...(m.quads ? { quads: read(m.quads) as Uint8Array } : {}),
      indices: read(m.indices) as Uint32Array,
    }
  }
  // Files saved before point clouds existed have no pointClouds section.
  const pointClouds: Record<string, PointCloudData> = {}
  for (const [id, c] of Object.entries(parsed.scene.pointClouds ?? {})) {
    pointClouds[id] = {
      positions: read(c.positions) as Float32Array,
      ...(c.colors ? { colors: read(c.colors) as Float32Array } : {}),
      ...(c.normals ? { normals: read(c.normals) as Float32Array } : {}),
    }
  }
  const textures: Record<string, import('./types').TextureAsset> = {}
  for (const [id, tx] of Object.entries(parsed.scene.textures ?? {})) textures[id] = { ...tx, data: read(tx.data) as Uint8Array }
  // Files saved before skinning existed have no skins section.
  const skins: Record<string, import('./types').SkinData> = {}
  for (const [id, sk] of Object.entries(parsed.scene.skins ?? {})) {
    skins[id] = {
      armatureId: sk.armatureId,
      bones: sk.bones,
      inverseBind: read(sk.inverseBind) as Float32Array,
      bindMatrix: read(sk.bindMatrix) as Float32Array,
      joints: read(sk.joints) as Uint32Array,
      weights: read(sk.weights) as Float32Array,
    }
  }
  return { ...parsed, scene: { ...parsed.scene, meshes, pointClouds, textures, ...(Object.keys(skins).length ? { skins } : {}) } }
}
