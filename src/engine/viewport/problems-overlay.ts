import * as THREE from 'three'
import type { MeshProblemMarkers } from '@/geometry/repair/analyze'

/** Problem markers shown on a node (Print 3D › Checks › Show problems). */
export interface ProblemOverlayData {
  nodeId: string
  markers: MeshProblemMarkers
}

/** Colours: holes red, non-manifold orange, flipped magenta, degenerate yellow. */
export const PROBLEM_COLORS = { open: '#ff4d4f', nonManifold: '#ff9f1a', flipped: '#e040fb', degenerate: '#ffd60a' } as const

/**
 * Lines and points over a node where its mesh has errors (B10.5). A child of the node's object,
 * drawn on top of everything so hidden edges are found too; the document is untouched.
 */
export class ProblemsOverlay {
  private data: ProblemOverlayData | null = null
  private readonly group = new THREE.Group()
  private readonly objectFor: (id: string) => THREE.Object3D | undefined

  constructor(objectFor: (id: string) => THREE.Object3D | undefined) {
    this.objectFor = objectFor
    this.group.userData.formaxHelper = true
    this.group.renderOrder = 10
  }

  set(data: ProblemOverlayData | null): void {
    this.data = data
    this.clear()
    if (data) {
      const m = data.markers
      const line = (positions: Float32Array, color: string) => {
        if (!positions.length) return
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
        const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false }))
        l.renderOrder = 10
        l.raycast = () => {}
        l.userData.formaxHelper = true
        this.group.add(l)
      }
      line(m.open, PROBLEM_COLORS.open)
      line(m.nonManifold, PROBLEM_COLORS.nonManifold)
      line(m.flipped, PROBLEM_COLORS.flipped)
      if (m.degenerate.length) {
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(m.degenerate, 3))
        const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: PROBLEM_COLORS.degenerate, size: 6, sizeAttenuation: false, depthTest: false, transparent: true, toneMapped: false }))
        pts.renderOrder = 10
        pts.raycast = () => {}
        pts.userData.formaxHelper = true
        this.group.add(pts)
      }
    }
    this.install()
  }

  install(): void {
    const target = this.data ? this.objectFor(this.data.nodeId) : undefined
    if (!target || this.group.children.length === 0) {
      this.group.removeFromParent()
      return
    }
    if (this.group.parent !== target) target.add(this.group)
  }

  /** Draws the markers again over the finished frame (after the selection outline). Needs autoClear off. */
  drawOnTop(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    if (!this.group.parent || !this.group.children.length) return
    renderer.render(this.group, camera)
  }

  private clear(): void {
    for (const c of [...this.group.children]) {
      const o = c as THREE.Mesh
      o.geometry.dispose()
      ;(o.material as THREE.Material).dispose()
      this.group.remove(c)
    }
  }

  dispose(): void {
    this.clear()
    this.group.removeFromParent()
  }
}
