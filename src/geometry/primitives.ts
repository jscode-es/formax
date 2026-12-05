import { withNormals, type MeshData } from './mesh/mesh-data'

/**
 * Primitive generators (pure TS). All are centred at the origin, Y up, sized ~1 unit,
 * with UVs. Faces with hard edges (box, caps) get their own vertices so normals stay flat.
 */
export type PrimitiveKind = 'cube' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane'

class Builder {
  positions: number[] = []
  normals: number[] = []
  uvs: number[] = []
  indices: number[] = []
  /** One per triangle: 1 on the first half of a quad (MeshData.quads). */
  quadFlags: number[] = []

  vertex(p: [number, number, number], n: [number, number, number], uv: [number, number]): number {
    this.positions.push(...p)
    this.normals.push(...n)
    this.uvs.push(...uv)
    return this.positions.length / 3 - 1
  }

  tri(a: number, b: number, c: number) {
    this.indices.push(a, b, c)
    this.quadFlags.push(0)
  }

  /** Two triangles (a, b, c) and (a, c, d); kept as one quad face unless `asQuad` is false. */
  quad(a: number, b: number, c: number, d: number, asQuad = true) {
    this.indices.push(a, b, c, a, c, d)
    this.quadFlags.push(asQuad ? 1 : 0, 0)
  }

  build(): MeshData {
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      uvs: new Float32Array(this.uvs),
      indices: new Uint32Array(this.indices),
      ...(this.quadFlags.includes(1) ? { quads: Uint8Array.from(this.quadFlags) } : {}),
    }
  }
}

export function createCube(size = 1): MeshData {
  const h = size / 2
  const b = new Builder()
  // [normal, u axis, v axis]
  const faces: [[number, number, number], [number, number, number], [number, number, number]][] = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ]
  for (const [n, u, v] of faces) {
    const corner = (su: number, sv: number): [number, number, number] => [
      (n[0] + u[0] * su + v[0] * sv) * h,
      (n[1] + u[1] * su + v[1] * sv) * h,
      (n[2] + u[2] * su + v[2] * sv) * h,
    ]
    const a = b.vertex(corner(-1, -1), n, [0, 0])
    const c1 = b.vertex(corner(1, -1), n, [1, 0])
    const c2 = b.vertex(corner(1, 1), n, [1, 1])
    const d = b.vertex(corner(-1, 1), n, [0, 1])
    b.quad(a, c1, c2, d)
  }
  return b.build()
}

export function createPlane(size = 2, segments = 1): MeshData {
  const b = new Builder()
  const h = size / 2
  for (let j = 0; j <= segments; j++) {
    for (let i = 0; i <= segments; i++) {
      const u = i / segments, v = j / segments
      b.vertex([-h + u * size, 0, h - v * size], [0, 1, 0], [u, v])
    }
  }
  const row = segments + 1
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * row + i
      b.quad(a, a + 1, a + row + 1, a + row)
    }
  }
  return b.build()
}

export function createSphere(radius = 0.5, widthSegments = 32, heightSegments = 16): MeshData {
  const b = new Builder()
  for (let y = 0; y <= heightSegments; y++) {
    const v = y / heightSegments
    const theta = v * Math.PI
    for (let x = 0; x <= widthSegments; x++) {
      const u = x / widthSegments
      const phi = u * Math.PI * 2
      const n: [number, number, number] = [-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)]
      b.vertex([n[0] * radius, n[1] * radius, n[2] * radius], n, [u, 1 - v])
    }
  }
  const row = widthSegments + 1
  for (let y = 0; y < heightSegments; y++) {
    for (let x = 0; x < widthSegments; x++) {
      const a = y * row + x, c = a + row
      // Pole rows are triangle fans; the rows between are quads (same two triangles).
      if (y !== 0 && y !== heightSegments - 1) b.quad(a + 1, a, c, c + 1)
      else if (y !== 0) b.tri(a, c, a + 1)
      else if (y !== heightSegments - 1) b.tri(a + 1, c, c + 1)
    }
  }
  return b.build()
}

/** Cylinder or cone (radiusTop = 0). */
export function createCylinder(radiusTop = 0.5, radiusBottom = 0.5, height = 1, radialSegments = 32): MeshData {
  const b = new Builder()
  const h = height / 2
  const slope = (radiusBottom - radiusTop) / height
  // Side
  for (let y = 0; y <= 1; y++) {
    const r = y === 0 ? radiusTop : radiusBottom
    const py = y === 0 ? h : -h
    for (let x = 0; x <= radialSegments; x++) {
      const u = x / radialSegments
      const a = u * Math.PI * 2
      const sin = Math.sin(a), cos = Math.cos(a)
      const len = Math.hypot(1, slope)
      b.vertex([r * sin, py, r * cos], [sin / len, slope / len, cos / len], [u, 1 - y])
    }
  }
  const row = radialSegments + 1
  // A cone's side meets at the apex: those are triangles, not quads.
  for (let x = 0; x < radialSegments; x++) b.quad(x, x + row, x + row + 1, x + 1, radiusTop > 0 && radiusBottom > 0)
  // Caps
  for (const top of [true, false]) {
    const r = top ? radiusTop : radiusBottom
    if (r <= 0) continue
    const py = top ? h : -h
    const ny = top ? 1 : -1
    const center = b.vertex([0, py, 0], [0, ny, 0], [0.5, 0.5])
    const start = center + 1
    for (let x = 0; x <= radialSegments; x++) {
      const a = (x / radialSegments) * Math.PI * 2
      b.vertex([r * Math.sin(a), py, r * Math.cos(a)], [0, ny, 0], [Math.sin(a) * 0.5 + 0.5, Math.cos(a) * 0.5 + 0.5])
    }
    for (let x = 0; x < radialSegments; x++) {
      if (top) b.tri(center, start + x, start + x + 1)
      else b.tri(center, start + x + 1, start + x)
    }
  }
  return b.build()
}

export function createTorus(radius = 0.5, tube = 0.2, radialSegments = 16, tubularSegments = 48): MeshData {
  const b = new Builder()
  for (let j = 0; j <= radialSegments; j++) {
    for (let i = 0; i <= tubularSegments; i++) {
      const u = (i / tubularSegments) * Math.PI * 2
      const v = (j / radialSegments) * Math.PI * 2
      const cx = radius * Math.cos(u), cz = radius * Math.sin(u)
      const x = (radius + tube * Math.cos(v)) * Math.cos(u)
      const y = tube * Math.sin(v)
      const z = (radius + tube * Math.cos(v)) * Math.sin(u)
      const n: [number, number, number] = [(x - cx) / tube, y / tube, (z - cz) / tube]
      b.vertex([x, y, z], n, [i / tubularSegments, j / radialSegments])
    }
  }
  const row = tubularSegments + 1
  for (let j = 1; j <= radialSegments; j++) {
    for (let i = 1; i <= tubularSegments; i++) {
      const a = row * j + i - 1, bb = row * (j - 1) + i - 1, c = row * (j - 1) + i, d = row * j + i
      // Counter-clockwise seen from outside (front faces point the way the normals do).
      b.quad(bb, a, d, c) // triangles (bb, a, d) and (bb, d, c)
    }
  }
  return b.build()
}

export function createPrimitive(kind: PrimitiveKind): MeshData {
  switch (kind) {
    case 'cube': return createCube()
    case 'sphere': return createSphere()
    case 'cylinder': return createCylinder()
    case 'cone': return createCylinder(0, 0.5)
    case 'torus': return createTorus()
    case 'plane': return createPlane()
  }
}

export { withNormals }
