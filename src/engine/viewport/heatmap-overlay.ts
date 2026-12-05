import * as THREE from 'three'

/** Per-vertex values drawn as colours over a mesh (blue = 0, red = `max`). */
export interface Heatmap {
  nodeId: string
  positions: Float32Array
  indices: Uint32Array
  values: Float32Array
  max: number
}

/**
 * Colour overlay on a node (B10.4: deviation between an optimized mesh and its original). It is
 * a child of the node's object drawn just in front of it, so the document is untouched.
 */
export class HeatmapOverlay {
  private heat: Heatmap | null = null
  private readonly mesh: THREE.Mesh
  private readonly objectFor: (id: string) => THREE.Object3D | undefined

  constructor(objectFor: (id: string) => THREE.Object3D | undefined) {
    this.objectFor = objectFor
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))
    this.mesh.userData.formaxHelper = true
    this.mesh.raycast = () => {}
    this.mesh.matrixAutoUpdate = false
  }

  set(heat: Heatmap | null): void {
    this.heat = heat
    const g = new THREE.BufferGeometry()
    if (heat) {
      g.setAttribute('position', new THREE.BufferAttribute(heat.positions, 3))
      g.setIndex(new THREE.BufferAttribute(heat.indices, 1))
      const colors = new Float32Array(heat.values.length * 3)
      const k = heat.max > 0 ? 1 / heat.max : 0
      for (let i = 0; i < heat.values.length; i++) {
        const t = Math.min(1, heat.values[i]! * k)
        // Blue → cyan → green → yellow → red.
        colors[i * 3] = Math.min(1, Math.max(0, 2 * t - 0.5) * 1.6)
        colors[i * 3 + 1] = t < 0.5 ? Math.min(1, t * 2.2) : Math.max(0, (1 - t) * 2.2)
        colors[i * 3 + 2] = Math.max(0, 1 - t * 2.2)
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    }
    this.mesh.geometry.dispose()
    this.mesh.geometry = g
    this.install()
  }

  install(): void {
    const target = this.heat ? this.objectFor(this.heat.nodeId) : undefined
    if (!target) {
      this.mesh.removeFromParent()
      return
    }
    if (this.mesh.parent !== target) target.add(this.mesh)
    this.mesh.matrix.identity()
  }

  dispose(): void {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}
