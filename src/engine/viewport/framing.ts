import * as THREE from 'three'
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js'

/** Moves the camera so `objects` (or a default box when empty) fill the view. */
export function frameObjects(camera: THREE.PerspectiveCamera, controls: OrbitControls, objects: THREE.Object3D[]): void {
  const box = new THREE.Box3()
  for (const o of objects) box.expandByObject(o)
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(2, 2, 2))

  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const radius = Math.max(sphere.radius, 0.25)
  const fov = THREE.MathUtils.degToRad(camera.fov)
  const distance = (radius / Math.sin(fov / 2)) * 1.15
  const dir = camera.position.clone().sub(controls.target).normalize()
  if (dir.lengthSq() === 0) dir.set(0.6, 0.45, 0.75).normalize()

  controls.target.copy(sphere.center)
  camera.position.copy(sphere.center).addScaledVector(dir, distance)
  camera.near = Math.max(0.01, distance / 1000)
  camera.far = distance * 1000
  camera.updateProjectionMatrix()
  controls.update()
}
