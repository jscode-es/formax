import * as THREE from 'three'
import { ORIGINAL_MATERIAL as ORIGINAL } from './scene-sync'

/** Mirrors ShadingMode in the viewport store (kept here so the engine does not depend on UI stores). */
export type ShadingMode = 'wireframe' | 'solid' | 'normals' | 'texture' | 'lit'

const shared = {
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
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || obj.userData.formaxHelper) return
    const original = (obj.userData[ORIGINAL] ??= obj.material) as AnyMaterial
    if (!original) return

    // Dispose a previous per-mesh unlit copy before replacing it.
    if (obj.userData.formaxUnlit && obj.material !== original) (obj.material as THREE.Material).dispose()
    obj.userData.formaxUnlit = false

    switch (mode) {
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
  })
}
