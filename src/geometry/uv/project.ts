/**
 * Project from view (B7.1), pure TS: UVs taken from where each vertex appears on screen, like
 * holding a slide projector where the camera is. The projection is fitted into the 0..1 square
 * keeping its proportions. Vertices keep their indices (no splitting).
 */
import type { MeshData } from '../mesh/mesh-data'
import { invert, multiply, type Mat4 } from '../mesh/transform'

/** `meshWorld`: the mesh's world matrix; `cameraWorld`: the camera's (looking down its −Z). */
export function projectFromView(mesh: MeshData, meshWorld: Mat4, cameraWorld: Mat4, perspective: boolean): MeshData {
  const toCamera = multiply(invert(cameraWorld)!, meshWorld)
  const m = toCamera
  const p = mesh.positions
  const n = p.length / 3
  const uv = new Float32Array(n * 2)
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity
  for (let i = 0; i < n; i++) {
    const x = p[i * 3]!, y = p[i * 3 + 1]!, z = p[i * 3 + 2]!
    const cx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!
    const cy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!
    const cz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!
    // In front of the camera z < 0; points at or behind it are clamped close to the lens.
    const depth = perspective ? Math.max(1e-4, -cz) : 1
    const u = cx / depth, v = cy / depth
    uv[i * 2] = u
    uv[i * 2 + 1] = v
    u0 = Math.min(u0, u)
    u1 = Math.max(u1, u)
    v0 = Math.min(v0, v)
    v1 = Math.max(v1, v)
  }
  const size = Math.max(u1 - u0, v1 - v0) || 1
  // Centred in the square, same scale on both axes.
  const ou = (size - (u1 - u0)) / 2, ov = (size - (v1 - v0)) / 2
  for (let i = 0; i < n; i++) {
    uv[i * 2] = (uv[i * 2]! - u0 + ou) / size
    uv[i * 2 + 1] = (uv[i * 2 + 1]! - v0 + ov) / size
  }
  return { ...mesh, uvs: uv }
}
