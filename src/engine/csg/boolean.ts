import * as THREE from 'three'
import { ADDITION, Brush, Evaluator, INTERSECTION, SUBTRACTION } from 'three-bvh-csg'
import type { Scene, SceneNode } from '@/core/project/types'
import type { MeshData } from '@/geometry/mesh/mesh-data'

export type BooleanOp = 'union' | 'difference' | 'intersect'

const OPS = { union: ADDITION, difference: SUBTRACTION, intersect: INTERSECTION } as const

/** World matrix of a node, composing its ancestors' transforms. */
export function worldMatrix(scene: Scene, id: string): THREE.Matrix4 {
  const chain: SceneNode[] = []
  let cur: SceneNode | undefined = scene.nodes[id]
  while (cur) {
    chain.unshift(cur)
    cur = cur.parentId ? scene.nodes[cur.parentId] : undefined
  }
  const m = new THREE.Matrix4()
  for (const n of chain) {
    const local = new THREE.Matrix4().compose(
      new THREE.Vector3(...n.transform.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...n.transform.rotation)),
      new THREE.Vector3(...n.transform.scale),
    )
    m.multiply(local)
  }
  return m
}

/** CSG needs identical attribute sets on every operand: position + normal + uv. */
function toGeometry(mesh: MeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(mesh.positions.slice(), 3))
  g.setIndex(new THREE.BufferAttribute(mesh.indices.slice(), 1))
  if (mesh.normals) g.setAttribute('normal', new THREE.BufferAttribute(mesh.normals.slice(), 3))
  else g.computeVertexNormals()
  g.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs ? mesh.uvs.slice() : new Float32Array((mesh.positions.length / 3) * 2), 2))
  return g
}

function brushFor(mesh: MeshData, matrix: THREE.Matrix4): Brush {
  const brush = new Brush(toGeometry(mesh))
  matrix.decompose(brush.position, brush.quaternion, brush.scale)
  brush.updateMatrixWorld(true)
  return brush
}

function toMeshData(geometry: THREE.BufferGeometry): MeshData {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined
  const index = geometry.getIndex()
  return {
    positions: Float32Array.from(pos.array as ArrayLike<number>),
    ...(normal ? { normals: Float32Array.from(normal.array as ArrayLike<number>) } : {}),
    ...(uv ? { uvs: Float32Array.from(uv.array as ArrayLike<number>) } : {}),
    indices: index ? Uint32Array.from(index.array as ArrayLike<number>) : Uint32Array.from({ length: pos.count }, (_, i) => i),
  }
}

/**
 * Boolean of mesh node A with nodes B (applied in order). Result is expressed in A's
 * local space so A keeps its transform. Throws if a node is not a mesh.
 */
export function booleanNodes(scene: Scene, aId: string, bIds: readonly string[], op: BooleanOp): MeshData {
  const meshOf = (id: string) => {
    const n = scene.nodes[id]
    const m = n?.kind === 'mesh' ? scene.meshes[n.meshId] : undefined
    if (!m) throw new Error(`Node ${id} is not a mesh`)
    return m
  }
  const evaluator = new Evaluator()
  evaluator.useGroups = false
  evaluator.attributes = ['position', 'normal', 'uv']

  const aMatrix = worldMatrix(scene, aId)
  let result: Brush = brushFor(meshOf(aId), aMatrix)
  for (const id of bIds) {
    const next = evaluator.evaluate(result, brushFor(meshOf(id), worldMatrix(scene, id)), OPS[op])
    next.updateMatrixWorld(true)
    result = next
  }
  // Evaluator output is in world space: bring it back into A's local space.
  const geometry = result.geometry.clone()
  geometry.applyMatrix4(result.matrixWorld)
  geometry.applyMatrix4(aMatrix.clone().invert())
  return toMeshData(geometry)
}
