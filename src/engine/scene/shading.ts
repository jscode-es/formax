import * as THREE from 'three'
import { polygonEdges } from '@/geometry/mesh/quads'
import { ORIGINAL_MATERIAL as ORIGINAL } from './scene-sync'

/** Mirrors ShadingMode in the viewport store (kept here so the engine does not depend on UI stores). */
export type ShadingMode = 'points' | 'wireframe' | 'solid' | 'normals' | 'uv' | 'texture' | 'lit'

/** Child Points object that shows a mesh as its vertices (points mode). Shares the mesh geometry. */
const POINTS_VIEW = 'formaxPointsView'
/** Child LineSegments that draws a mesh with quad faces as polygons (no diagonals) in wireframe. */
const QUAD_WIRE = 'formaxQuadWire'

/** Procedural UV checker (8×8 squares with a colour ramp, so orientation and stretching are visible). */
function checkerTexture(): THREE.DataTexture {
  const size = 256
  const cells = 8
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = Math.floor((x / size) * cells), cy = Math.floor((y / size) * cells)
      const dark = (cx + cy) % 2 === 0
      const i = (y * size + x) * 4
      // Hue ramp across U (red → blue) and brightness across V keeps every cell unique.
      const r = 90 + (cx / (cells - 1)) * 120, b = 210 - (cx / (cells - 1)) * 120, g = 110 + (cy / (cells - 1)) * 90
      const k = dark ? 0.45 : 1
      data[i] = r * k
      data[i + 1] = g * k
      data[i + 2] = b * k
      data[i + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.NearestFilter
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

const shared = {
  uv: new THREE.MeshBasicMaterial({ toneMapped: false, map: checkerTexture() }),
  hidden: new THREE.MeshBasicMaterial({ visible: false }),
  pointsView: new THREE.PointsMaterial({ toneMapped: false, color: 0xc9cbd6, size: 3, sizeAttenuation: false }),
  wireframe: new THREE.MeshBasicMaterial({ toneMapped: false, color: 0xc9cbd6, wireframe: true }),
  quadWire: new THREE.LineBasicMaterial({ toneMapped: false, color: 0xc9cbd6 }),
  solid: new THREE.MeshStandardMaterial({ toneMapped: false, color: 0xbfc1c9, roughness: 0.8, metalness: 0 }),
  normals: new THREE.MeshNormalMaterial({ toneMapped: false }),
}

type AnyMaterial = THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null }

/** Unlit copy of the original material that keeps its colour and texture. */
function unlitFrom(original: AnyMaterial): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ toneMapped: false, color: original.color ?? new THREE.Color(0xffffff), map: original.map ?? null })
}

/** X-ray opacity: enough to read the silhouette, see-through enough to find hidden parts. */
const XRAY_OPACITY = 0.3

/**
 * Swaps the material of every mesh in `root` for the given shading mode.
 * The real material is kept in userData and restored for "lit".
 * `xray` (B16.6) makes the surface see-through in the shaded modes (not in points/wireframe).
 */
export function applyShading(root: THREE.Object3D, mode: ShadingMode, xray = false): void {
  shared.pointsView.size = 3 * (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1)
  const meshes: THREE.Mesh[] = []
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !obj.userData.formaxHelper) meshes.push(obj)
  })
  for (const obj of meshes) {
    syncPointsView(obj, mode === 'points')
    const quadWire = syncQuadWire(obj, mode === 'wireframe')
    const original = (obj.userData[ORIGINAL] ??= obj.material) as AnyMaterial
    if (!original) return

    // Dispose a previous per-mesh copy (unlit or x-ray) before replacing it.
    if ((obj.userData.formaxUnlit || obj.userData.formaxXray) && obj.material !== original) (obj.material as THREE.Material).dispose()
    obj.userData.formaxUnlit = false
    obj.userData.formaxXray = false

    switch (mode) {
      case 'points':
        obj.material = shared.hidden
        break
      case 'wireframe':
        obj.material = quadWire ? shared.hidden : shared.wireframe
        break
      case 'solid':
      case 'normals':
      case 'uv':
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
    if (xray && mode !== 'points' && mode !== 'wireframe') {
      const base = obj.material as THREE.Material
      const see = base.clone()
      see.transparent = true
      see.opacity = XRAY_OPACITY
      see.depthWrite = false
      see.side = THREE.DoubleSide
      if (obj.userData.formaxUnlit) base.dispose() // the clone replaces the unlit copy
      obj.userData.formaxUnlit = false
      obj.userData.formaxXray = true
      obj.material = see
    }
  }
}

/** Polygon edges per geometry (built once: a few hundred ms for a million triangles). */
const quadEdgeGeometries = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()

function quadEdgesFor(geo: THREE.BufferGeometry): THREE.BufferGeometry | null {
  const quads = geo.userData.quads
  const index = geo.getIndex()
  if (!(quads instanceof Uint8Array) || !index || !quads.includes(1)) return null
  let edges = quadEdgeGeometries.get(geo)
  if (!edges) {
    edges = new THREE.BufferGeometry()
    edges.setAttribute('position', geo.getAttribute('position')) // shared: follows edits of positions
    edges.setIndex(new THREE.BufferAttribute(polygonEdges({ indices: Uint32Array.from(index.array), quads }), 1))
    quadEdgeGeometries.set(geo, edges)
  }
  return edges
}

/**
 * Wireframe of a mesh with quad faces (B10.2): its polygon edges as a child LineSegments, so the
 * hidden diagonal of each quad is not drawn. Returns whether the mesh uses it.
 */
function syncQuadWire(mesh: THREE.Mesh, on: boolean): boolean {
  let view = mesh.userData[QUAD_WIRE] as THREE.LineSegments | undefined
  const edges = on ? quadEdgesFor(mesh.geometry as THREE.BufferGeometry) : null
  if (!edges) {
    if (view) {
      view.removeFromParent()
      delete mesh.userData[QUAD_WIRE]
    }
    return false
  }
  if (!view) {
    view = new THREE.LineSegments(edges, shared.quadWire)
    view.userData.formaxHelper = true
    view.raycast = () => {} // picking goes through the (hidden) mesh
    mesh.userData[QUAD_WIRE] = view
    mesh.add(view)
  }
  view.geometry = edges
  return true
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
