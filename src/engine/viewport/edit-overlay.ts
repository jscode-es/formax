import * as THREE from 'three'
import { edges, faceCenter, parseEdge, selectionVertices, vertex, type EditMesh, type SelectMode } from '@/geometry/edit/edit-mesh'

const EDGE = 0x5c5f6b
const ACCENT = 0x8b8fff
const VERTEX = 0xc9cbd6

export interface EditView {
  mesh: EditMesh
  mode: SelectMode
  selection: readonly (number | string)[]
}

/** Edges, vertices and selected faces drawn on top of the object being edited. */
export class EditOverlay {
  readonly group = new THREE.Group()
  private readonly materials = {
    edges: new THREE.LineBasicMaterial({ toneMapped: false, color: EDGE, depthTest: true }),
    selEdges: new THREE.LineBasicMaterial({ toneMapped: false, color: ACCENT, depthTest: false }),
    points: new THREE.PointsMaterial({ toneMapped: false, color: VERTEX, size: 6, sizeAttenuation: false, depthTest: true }),
    selPoints: new THREE.PointsMaterial({ toneMapped: false, color: ACCENT, size: 8, sizeAttenuation: false, depthTest: false }),
    faces: new THREE.MeshBasicMaterial({ toneMapped: false, color: ACCENT, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  }

  constructor() {
    this.group.userData.formaxHelper = true
    this.group.renderOrder = 998
  }

  update(target: THREE.Object3D | null, view: EditView | null): void {
    this.clear()
    if (!target || !view) {
      this.group.removeFromParent()
      return
    }
    if (this.group.parent !== target) target.add(this.group)
    const { mesh, mode, selection } = view
    const selVerts = new Set(selectionVertices(mesh, mode, selection))
    const selEdgeSet = new Set(mode === 'edge' ? selection.map(String) : [])

    // All edges (lifted by drawing after the mesh; depth-tested so hidden ones stay hidden).
    const all = edges(mesh)
    const seg: number[] = []
    const selSeg: number[] = []
    for (const k of all) {
      const [a, b] = parseEdge(k)
      const selected = selEdgeSet.has(k) || (mode !== 'edge' && selVerts.has(a) && selVerts.has(b) && mode !== 'vertex')
      ;(selected ? selSeg : seg).push(...vertex(mesh, a), ...vertex(mesh, b))
    }
    this.add(new THREE.LineSegments(this.geo(seg), this.materials.edges))
    if (selSeg.length) this.add(new THREE.LineSegments(this.geo(selSeg), this.materials.selEdges))

    if (mode === 'vertex') {
      const pts: number[] = []
      const selPts: number[] = []
      for (let i = 0; i < mesh.positions.length / 3; i++) (selVerts.has(i) ? selPts : pts).push(...vertex(mesh, i))
      this.add(new THREE.Points(this.geo(pts), this.materials.points))
      if (selPts.length) this.add(new THREE.Points(this.geo(selPts), this.materials.selPoints))
    }

    if (mode === 'face' && selection.length) {
      const tris: number[] = []
      for (const f of selection.map(Number)) {
        const loop = mesh.faces[f]
        if (!loop) continue
        for (let k = 1; k < loop.length - 1; k++) tris.push(...vertex(mesh, loop[0]!), ...vertex(mesh, loop[k]!), ...vertex(mesh, loop[k + 1]!))
      }
      this.add(new THREE.Mesh(this.geo(tris), this.materials.faces))
      // Face dots at centres, like Blender's face-select mode.
      this.add(new THREE.Points(this.geo(selection.flatMap((f) => (mesh.faces[Number(f)] ? faceCenter(mesh, Number(f)) : []))), this.materials.selPoints))
    }
  }

  dispose(): void {
    this.clear()
    this.group.removeFromParent()
    Object.values(this.materials).forEach((m) => m.dispose())
  }

  private geo(data: number[]): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(data, 3))
    return g
  }

  private add(o: THREE.Object3D) {
    o.userData.formaxHelper = true
    o.renderOrder = 998
    o.raycast = () => {} // never pickable
    this.group.add(o)
  }

  private clear(): void {
    for (const c of [...this.group.children]) {
      ;(c as THREE.Mesh).geometry?.dispose()
      this.group.remove(c)
    }
  }
}

/** Element under a raycast hit on the edited object. */
export function elementFromHit(
  mesh: EditMesh,
  faceOfTriangle: Uint32Array,
  mode: SelectMode,
  triangleIndex: number,
  localPoint: THREE.Vector3,
): number | string | null {
  const face = faceOfTriangle[triangleIndex]
  if (face === undefined) return null
  if (mode === 'face') return face
  const loop = mesh.faces[face]!
  if (mode === 'vertex') {
    let best = loop[0]!, bestD = Infinity
    for (const v of loop) {
      const d = localPoint.distanceToSquared(new THREE.Vector3(...vertex(mesh, v)))
      if (d < bestD) {
        bestD = d
        best = v
      }
    }
    return best
  }
  let bestKey: string | null = null, bestD = Infinity
  const line = new THREE.Line3()
  const closest = new THREE.Vector3()
  loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length]!
    line.set(new THREE.Vector3(...vertex(mesh, a)), new THREE.Vector3(...vertex(mesh, b)))
    line.closestPointToPoint(localPoint, true, closest)
    const d = closest.distanceToSquared(localPoint)
    if (d < bestD) {
      bestD = d
      bestKey = a < b ? `${a}_${b}` : `${b}_${a}`
    }
  })
  return bestKey
}
