/**
 * AI › Postprocess › Bake detail (B19.2, ADR 0048): the model is generated dense, reduced to the
 * target and the detail lost in the reduction comes back as normal and AO maps baked from the
 * dense copy. Pure: the numbers the flow uses, sized to the model.
 */
import type { BakeOptions } from '@/geometry/bake/bake'

/** Faces asked of the shape model when baking: enough detail to bake, light enough to reduce and ray-trace. */
export const BAKE_DETAIL_FACES = 500_000

export const BAKE_DETAIL_SIZES = ['1024', '2048'] as const

/** Bake settings relative to the model's size (generated models come at any scale). */
export function bakeDetailOptions(positions: ArrayLike<number>, size: number): Omit<BakeOptions, 'rows'> {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 2 < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = positions[i + a]!
      if (v < min[a]!) min[a] = v
      if (v > max[a]!) max[a] = v
    }
  }
  const diagonal = positions.length >= 3 ? Math.hypot(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) : 0
  const d = diagonal > 0 ? diagonal : 1
  return { size, normal: true, ao: true, cage: d * 0.015, aoSamples: 16, aoDistance: d * 0.1 }
}

/** Whether reducing to `target` leaves anything to bake (the model is not already that light). */
export const worthBaking = (triangles: number, target: number): boolean => triangles > target * 1.1
