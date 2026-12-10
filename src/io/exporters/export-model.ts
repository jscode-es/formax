import * as THREE from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { PLYExporter } from 'three/addons/exporters/PLYExporter.js'
import { STLExporter } from 'three/addons/exporters/STLExporter.js'
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js'
import { descendants } from '@/core/project/scene-ops'
import type { Scene } from '@/core/project/types'
import { EDITOR_PROXY, ORIGINAL_MATERIAL, SceneSync } from '@/engine/scene/scene-sync'
import { SUPPORTED_EXPORT_FORMATS, type ExportFormat } from '../profiles/export-profiles'
import { writeFbx } from './fbx-writer'
import { writeObj } from './obj-writer'
import { write3mf, type ThreeMfMesh } from './threemf'
import { buildAnimationClip, type ClipTiming } from './animation-clip'
import { allClips } from '@/core/animation/clips'

export interface ExportSettings {
  format: ExportFormat
  upAxis: 'y' | 'z'
  scale: number
  /** Export only these nodes (and their children). Empty = whole scene. */
  nodeIds?: readonly string[]
  /** Keyframe timing (glTF only): without it, animation is left out. */
  animation?: ClipTiming
}

export class ExportError extends Error {}

/** Builds a Three.js tree for the document, with the profile's axis and scale applied. */
async function buildRoot(scene: Scene, settings: ExportSettings): Promise<{ root: THREE.Group; dispose: () => void; clips: THREE.AnimationClip[] }> {
  let source = scene
  if (settings.nodeIds?.length) {
    const keep = new Set(settings.nodeIds.flatMap((id) => [id, ...descendants(scene, id)]))
    const nodes = Object.fromEntries(Object.entries(scene.nodes).filter(([id]) => keep.has(id)))
    // Selected nodes become roots of the exported scene.
    const rootIds = settings.nodeIds.filter((id) => !scene.nodes[id]?.parentId || !keep.has(scene.nodes[id]!.parentId!))
    for (const id of rootIds) nodes[id] = { ...nodes[id]!, parentId: null }
    source = { ...scene, nodes, rootIds }
  }
  const content = new THREE.Group()
  const sync = new SceneSync(content)
  sync.update(source)
  await sync.texturesReady() // textures are decoded asynchronously
  // Editor-only shapes of lights and cameras never go into files.
  const proxies: THREE.Object3D[] = []
  content.traverse((o) => {
    if (o.userData[EDITOR_PROXY]) proxies.push(o)
  })
  for (const p of proxies) p.removeFromParent()
  stripEditorData(content)
  const root = new THREE.Group()
  root.name = 'ForMax'
  root.add(content)
  content.scale.setScalar(settings.scale)
  if (settings.upAxis === 'z') content.rotation.x = Math.PI / 2 // Y-up → Z-up
  root.updateMatrixWorld(true)
  // One glTF animation per clip (ADR 0017): engines import them as separate actions.
  const timing = settings.animation
  const clips = timing
    ? allClips(source.animation, 'Animation')
        .map((c) => buildAnimationClip({ ...source, animation: { tracks: c.tracks } }, (id) => sync.objectFor(id), timing, c.name))
        .filter((c): c is THREE.AnimationClip => !!c)
    : []
  return { root, dispose: () => sync.dispose(), clips }
}

const isThreeObject = (v: unknown): boolean =>
  typeof v === 'object' && v !== null && ('isMaterial' in v || 'isTexture' in v || 'isObject3D' in v || 'isBufferGeometry' in v)

/**
 * Editor-only data never goes into files. SceneSync keeps the live material in `userData` (for the
 * shading modes), and the glTF exporter writes `userData` as node extras: the material, its textures
 * included, became up to ~100 MB of JSON in a 40k-triangle GLB (B19.0.1). Plain values (the node id)
 * stay; Three.js objects go.
 */
export function stripEditorData(root: THREE.Object3D): void {
  root.traverse((o) => {
    for (const [key, value] of Object.entries(o.userData)) {
      if (key === ORIGINAL_MATERIAL || isThreeObject(value)) delete o.userData[key]
    }
  })
}

/** Visible meshes as world-space triangles (profile scale and axis already in the matrices). */
function worldMeshes(root: THREE.Object3D): ThreeMfMesh[] {
  const out: ThreeMfMesh[] = []
  const v = new THREE.Vector3()
  root.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.formaxHelper) return
    const g = o.geometry as THREE.BufferGeometry
    const pos = g.getAttribute('position')
    if (!pos) return
    const positions = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld)
      positions.set([v.x, v.y, v.z], i * 3)
    }
    let indices = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: pos.count }, (_, i) => i)
    // Mirrored transforms flip the winding: keep faces pointing outwards.
    if (o.matrixWorld.determinant() < 0) {
      indices = indices.slice()
      for (let t = 0; t < indices.length; t += 3) [indices[t + 1], indices[t + 2]] = [indices[t + 2]!, indices[t + 1]!]
    }
    out.push({ name: o.name || 'Mesh', positions, indices })
  })
  return out
}

/** Serialises the document (or a selection) to the requested format. */
export async function exportModel(scene: Scene, settings: ExportSettings): Promise<Uint8Array> {
  if (!SUPPORTED_EXPORT_FORMATS.includes(settings.format)) {
    throw new ExportError(`Format not supported yet: ${settings.format}`)
  }
  const { root, dispose, clips } = await buildRoot(scene, settings)
  try {
    switch (settings.format) {
      case 'glb':
      case 'gltf': {
        const binary = settings.format === 'glb'
        // LOD levels are hidden in the editor but belong in the file: engines group "_LODn" on import.
        root.traverse((o) => {
          if (/_LOD\d+$/.test(o.name)) o.visible = true
        })
        const result = await new GLTFExporter().parseAsync(root, { binary, onlyVisible: true, ...(clips.length ? { animations: clips } : {}) })
        return binary ? new Uint8Array(result as ArrayBuffer) : new TextEncoder().encode(JSON.stringify(result, null, 2))
      }
      case 'obj':
        return new TextEncoder().encode(writeObj(root)) // keeps quad faces (B10.2)
      case 'fbx':
        return new TextEncoder().encode(writeFbx(root, clips)) // FBX 7.4 ASCII with textures, skins and clips
      case 'stl': {
        const view = new STLExporter().parse(root, { binary: true }) as DataView
        return new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
      }
      case 'ply':
        return await new Promise<Uint8Array>((resolve) => {
          new PLYExporter().parse(
            root,
            (data) => resolve(data instanceof ArrayBuffer ? new Uint8Array(data) : new TextEncoder().encode(String(data))),
            { binary: true },
          )
        })
      case '3mf':
        return write3mf(worldMeshes(root))
      case 'usd': {
        // USDZ (zipped USD with its textures): Apple Quick Look, Reality Composer, Blender, Omniverse.
        const bytes = await new USDZExporter().parseAsync(root, { maxTextureSize: 2048 })
        return new Uint8Array(bytes)
      }
      default:
        throw new ExportError(`Format not supported yet: ${settings.format}`)
    }
  } finally {
    dispose()
  }
}
