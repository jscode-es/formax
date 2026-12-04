import { composeTRS, multiply, type Mat4 } from '@/geometry/mesh/transform'
import type { Scene } from './types'

/** Node → world matrix (parent chain), same result as the viewport's matrixWorld. */
export function worldMatrix(scene: Scene, nodeId: string): Mat4 {
  const chain: string[] = []
  for (let id: string | null = nodeId; id; id = scene.nodes[id]?.parentId ?? null) chain.unshift(id)
  let m = composeTRS({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] })
  for (const id of chain) {
    const t = scene.nodes[id]!.transform
    m = multiply(m, composeTRS({ position: [...t.position], rotation: [...t.rotation], scale: [...t.scale] }))
  }
  return m
}
