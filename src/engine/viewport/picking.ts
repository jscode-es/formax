import * as THREE from 'three'
import { NODE_ID } from '../scene/scene-sync'

const raycaster = new THREE.Raycaster()
const ndc = new THREE.Vector2()

/** Returns the document node id under the pointer, or null. */
export function pickNode(event: { clientX: number; clientY: number }, canvas: HTMLCanvasElement, camera: THREE.Camera, root: THREE.Object3D): string | null {
  const rect = canvas.getBoundingClientRect()
  ndc.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
  raycaster.setFromCamera(ndc, camera)
  // Point clouds: hit radius scales with the view distance (points have a constant screen size).
  raycaster.params.Points = { threshold: Math.max(0.005, camera.position.length() * 0.01) }
  const hits = raycaster.intersectObject(root, true)
  // Bones draw over the mesh, so they win the click even when the surface is closer.
  hits.sort((a, b) => Number(!!b.object.userData.formaxBone) - Number(!!a.object.userData.formaxBone))
  for (const hit of hits) {
    let o: THREE.Object3D | null = hit.object
    if (!o.visible) continue
    while (o && o.userData[NODE_ID] === undefined) o = o.parent
    if (o) return o.userData[NODE_ID] as string
  }
  return null
}
