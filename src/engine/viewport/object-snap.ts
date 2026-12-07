import * as THREE from 'three'

/** What a dragged object sticks to (Modeling › Pivot & snapping › Snap to). */
export type SnapTarget = 'increment' | 'vertex' | 'edge' | 'face'

/** At most this many vertices of the dragged object are tried as the point that sticks. */
const MAX_SOURCE_POINTS = 20000

/**
 * Object snapping while dragging with the move gizmo: the dragged object moves so that one of its
 * own points lands on the vertex, edge or face of another object under the pointer.
 * - vertex / edge: the dragged vertex closest to the target point goes onto it;
 * - face: the dragged object's lowest point along the face normal goes onto the surface under
 *   the pointer, so it rests on it (a box dropped on a table).
 */
export class ObjectSnap {
  private readonly raycaster = new THREE.Raycaster()
  /** Dragged object's vertices in its own local space (sampled). */
  private source: Float32Array | null = null
  private targets: THREE.Object3D[] = []

  /** Prepares a drag of `obj`; `candidates` are the objects it may stick to. */
  begin(obj: THREE.Object3D, candidates: THREE.Object3D[]): void {
    const points: number[] = []
    const v = new THREE.Vector3()
    obj.updateMatrixWorld(true)
    const toLocal = new THREE.Matrix4().copy(obj.matrixWorld).invert()
    let total = 0
    obj.traverse((o) => {
      const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined
      if ((o as THREE.Mesh).isMesh && g?.attributes.position && !o.userData.formaxHelper) total += g.attributes.position.count
    })
    const stride = Math.max(1, Math.ceil(total / MAX_SOURCE_POINTS))
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh
      const pos = mesh.geometry?.attributes?.position as THREE.BufferAttribute | undefined
      if (!mesh.isMesh || !pos || o.userData.formaxHelper) return
      const m = new THREE.Matrix4().multiplyMatrices(toLocal, mesh.matrixWorld)
      for (let i = 0; i < pos.count; i += stride) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m)
        points.push(v.x, v.y, v.z)
      }
    })
    this.source = points.length ? Float32Array.from(points) : null
    this.targets = candidates
  }

  end(): void {
    this.source = null
    this.targets = []
  }

  /**
   * World-space offset that makes `obj` stick to what is under `ndc`, or null when nothing is
   * there. `obj.matrixWorld` must be current (after the gizmo moved it).
   */
  offset(obj: THREE.Object3D, ndc: THREE.Vector2, camera: THREE.Camera, target: Exclude<SnapTarget, 'increment'>): THREE.Vector3 | null {
    if (!this.source || this.targets.length === 0) return null
    this.raycaster.setFromCamera(ndc, camera)
    const hit = this.raycaster.intersectObjects(this.targets, true).find((h) => h.face && (h.object as THREE.Mesh).isMesh && h.object.visible && !h.object.userData.formaxHelper && !h.object.userData.formaxBone)
    if (!hit || !hit.face) return null
    const mesh = hit.object as THREE.Mesh
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute
    const corner = [hit.face.a, hit.face.b, hit.face.c].map((i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld))

    obj.updateMatrixWorld(true)
    const m = obj.matrixWorld
    const p = new THREE.Vector3()
    const src = this.source
    if (target === 'face') {
      const normal = hit.face.normal.clone().transformDirection(mesh.matrixWorld)
      // Face the ray: hitting the back of a face still rests the object on the visible side.
      if (normal.dot(this.raycaster.ray.direction) > 0) normal.negate()
      let best = Infinity
      const low = new THREE.Vector3()
      for (let i = 0; i < src.length; i += 3) {
        p.set(src[i]!, src[i + 1]!, src[i + 2]!).applyMatrix4(m)
        const d = p.dot(normal)
        if (d < best) {
          best = d
          low.copy(p)
        }
      }
      return hit.point.clone().sub(low)
    }
    const goal = target === 'vertex' ? closestCorner(corner, hit.point) : closestOnEdges(corner, hit.point)
    let best = Infinity
    const near = new THREE.Vector3()
    for (let i = 0; i < src.length; i += 3) {
      p.set(src[i]!, src[i + 1]!, src[i + 2]!).applyMatrix4(m)
      const d = p.distanceToSquared(goal)
      if (d < best) {
        best = d
        near.copy(p)
      }
    }
    return goal.sub(near)
  }
}

function closestCorner(corners: THREE.Vector3[], point: THREE.Vector3): THREE.Vector3 {
  return corners.reduce((a, b) => (a.distanceToSquared(point) <= b.distanceToSquared(point) ? a : b)).clone()
}

function closestOnEdges(c: THREE.Vector3[], point: THREE.Vector3): THREE.Vector3 {
  const line = new THREE.Line3()
  const out = new THREE.Vector3()
  let best = Infinity
  const tmp = new THREE.Vector3()
  for (let i = 0; i < 3; i++) {
    line.set(c[i]!, c[(i + 1) % 3]!)
    line.closestPointToPoint(point, true, tmp)
    const d = tmp.distanceToSquared(point)
    if (d < best) {
      best = d
      out.copy(tmp)
    }
  }
  return out
}
