import * as THREE from 'three'
import { polygonFaces } from '@/geometry/mesh/quads'

/**
 * OBJ writer (B10.2) for the export: like three's OBJExporter (world-space positions, normals and
 * UVs, one `o` per mesh), but quad faces stay quads (`f a b c d`), so retopologised meshes reach
 * Blender, Maya or ZBrush with their edge loops. Vertex colours go after the position (sRGB),
 * as three's exporter and loader do. The quads come from `geometry.userData.quads`
 * (MeshData.quads, set by SceneSync).
 */
export function writeObj(root: THREE.Object3D): string {
  const out: string[] = ['# ForMax']
  let vOffset = 1, tOffset = 1, nOffset = 1
  const v = new THREE.Vector3()
  const normalMatrix = new THREE.Matrix3()
  const color = new THREE.Color()

  root.updateMatrixWorld(true)
  root.traverseVisible((o) => {
    if (!(o instanceof THREE.Mesh) || o.userData.formaxHelper) return
    const g = o.geometry as THREE.BufferGeometry
    const pos = g.getAttribute('position')
    if (!pos) return
    const normal = g.getAttribute('normal')
    const uv = g.getAttribute('uv')
    const colors = g.getAttribute('color')
    out.push(`o ${(o.name || 'Mesh').replace(/\s+/g, '_')}`)

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld)
      if (colors) {
        color.fromBufferAttribute(colors, i)
        THREE.ColorManagement.workingToColorSpace(color, THREE.SRGBColorSpace)
        out.push(`v ${v.x} ${v.y} ${v.z} ${color.r} ${color.g} ${color.b}`)
      } else out.push(`v ${v.x} ${v.y} ${v.z}`)
    }
    // OBJ's UV origin is the image's bottom-left; ours follow glTF (top-left).
    if (uv) for (let i = 0; i < uv.count; i++) out.push(`vt ${uv.getX(i)} ${1 - uv.getY(i)}`)
    if (normal) {
      normalMatrix.getNormalMatrix(o.matrixWorld)
      for (let i = 0; i < normal.count; i++) {
        v.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize()
        out.push(`vn ${v.x} ${v.y} ${v.z}`)
      }
    }

    const indices = g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: pos.count }, (_, i) => i)
    const quads = g.userData.quads instanceof Uint8Array ? g.userData.quads : undefined
    const { loops, sizes } = polygonFaces({ indices, quads })
    // A mirrored transform flips the winding: reverse each face so it still points outwards.
    const flip = o.matrixWorld.determinant() < 0
    const ref = (i: number) => {
      const p = i + vOffset
      if (uv && normal) return `${p}/${i + tOffset}/${i + nOffset}`
      if (uv) return `${p}/${i + tOffset}`
      if (normal) return `${p}//${i + nOffset}`
      return `${p}`
    }
    let k = 0
    for (const size of sizes) {
      const face = Array.from(loops.subarray(k, k + size))
      if (flip) face.reverse()
      out.push(`f ${face.map(ref).join(' ')}`)
      k += size
    }

    vOffset += pos.count
    if (uv) tOffset += uv.count
    if (normal) nOffset += normal.count
  })
  return out.join('\n') + '\n'
}
