import * as THREE from 'three'
import { ORIGINAL_MATERIAL as ORIGINAL } from './scene-sync'

/** Mirrors ShadingMode in the viewport store (kept here so the engine does not depend on UI stores). */
export type ShadingMode = 'points' | 'wireframe' | 'solid' | 'normals' | 'texture' | 'lit'

/** Child Points object that shows a mesh as its vertices (points mode). Shares the mesh geometry. */
const POINTS_VIEW = 'formaxPointsView'

const shared = {
  hidden: new THREE.MeshBasicMaterial({ visible: false }),
  pointsView: new THREE.PointsMaterial({ color: 0xc9cbd6, size: 3, sizeAttenuation: false }),
  wireframe: new THREE.MeshBasicMaterial({ color: 0xc9cbd6, wireframe: true }),
  solid: new THREE.MeshStandardMaterial({ color: 0xbfc1c9, roughness: 0.8, metalness: 0 }),
  normals: new THREE.MeshNormalMaterial(),
}

type AnyMaterial = THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null }

/** Unlit copy of the original material that keeps its colour and texture. */
function unlitFrom(original: AnyMaterial): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: original.color ?? new THREE.Color(0xffffff), map: original.map ?? null })
}

/**
 * Swaps the material of every mesh in `root` for the given shading mode.
 * The real material is kept in userData and restored for "lit".
 */
export function applyShading(root: THREE.Object3D, mode: ShadingMode): void {
  shared.pointsView.size = 3 * (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
  const meshes: THREE.Mesh[] = []
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !obj.userData.formaxHelper) meshes.push(obj)
  })
  for (const obj of meshes) {
    syncPointsView(obj, mode === 'points')
    const original = (obj.userData[ORIGINAL] ??= obj.material) as AnyMaterial
    if (!original) return

    // Dispose a previous per-mesh unlit copy before replacing it.
    if (obj.userData.formaxUnlit && obj.material !== original) (obj.material as THREE.Material).dispose()
    obj.userData.formaxUnlit = false

    switch (mode) {
      case 'points':
        obj.material = shared.hidden
        break
      case 'wireframe':
      case 'solid':
      case 'normals':
        obj.material = shared[mode]
        break
      case 'texture':
        obj.material = unlitFrom(original)
        obj.userData.formaxUnlit = true
        break
      case 'lit':
        obj.material = original
        break
    }
  }
}

/** Adds / updates / removes the vertex-points view of a mesh. Point cloud objects keep their own look. */
function syncPointsView(mesh: THREE.Mesh, on: boolean): void {
  let view = mesh.userData[POINTS_VIEW] as THREE.Points | undefined
  if (!on) {
    if (view) {
      view.removeFromParent()
      delete mesh.userData[POINTS_VIEW]
    }
    return
  }
  if (!view) {
    view = new THREE.Points(mesh.geometry, shared.pointsView)
    view.userData.formaxHelper = true
    view.raycast = () => {} // picking goes through the (hidden) mesh
    mesh.userData[POINTS_VIEW] = view
    mesh.add(view)
  }
  view.geometry = mesh.geometry // follows geometry edits / modifiers
}
