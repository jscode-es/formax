import * as THREE from 'three'
import type { Scene } from '@/core/project/types'
import { SceneSync } from '../scene/scene-sync'

/**
 * Renders a small preview of a scene (3/4 view, studio light, transparent background)
 * and returns it as a WebP data URL. Uses a short-lived offscreen renderer.
 */
export function renderThumbnail(scene: Scene, size = 256): string {
  return render(scene, size, null) as string
}

/** Like renderThumbnail, but waits for the scene's textures to decode, so textured models show their textures. */
export function renderThumbnailAsync(scene: Scene, size = 256): Promise<string> {
  return render(scene, size, 'wait') as Promise<string>
}

function render(scene: Scene, size: number, wait: 'wait' | null): string | Promise<string> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setSize(size, size, false)
  renderer.setClearColor(0x000000, 0)

  const stage = new THREE.Scene()
  const content = new THREE.Group()
  stage.add(content)
  const sync = new SceneSync(content)
  sync.update(scene)

  stage.add(new THREE.HemisphereLight(0xffffff, 0x30303a, 1.6))
  const key = new THREE.DirectionalLight(0xffffff, 2.4)
  key.position.set(3, 5, 4)
  stage.add(key)

  const box = new THREE.Box3().setFromObject(content)
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(1, 1, 1))
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 1000)
  const distance = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(35 / 2))) * 1.05
  camera.position.copy(sphere.center).add(new THREE.Vector3(0.62, 0.48, 0.62).normalize().multiplyScalar(distance))
  camera.near = distance / 100
  camera.far = distance * 10
  camera.lookAt(sphere.center)
  camera.updateProjectionMatrix()

  const finish = () => {
    renderer.render(stage, camera)
    const url = renderer.domElement.toDataURL('image/webp', 0.85)
    sync.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    return url
  }
  return wait ? sync.texturesReady().then(finish, finish) : finish()
}
