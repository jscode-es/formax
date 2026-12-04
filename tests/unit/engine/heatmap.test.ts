import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { HeatmapOverlay } from '@/engine/viewport/heatmap-overlay'
import { createPlane } from '@/geometry/primitives'

describe('heatmap overlay', () => {
  it('colours vertices from blue (0) to red (max) on top of the node', () => {
    const plane = createPlane(2, 1)
    const object = new THREE.Group()
    const overlay = new HeatmapOverlay(() => object)
    overlay.set({ nodeId: 'n', positions: plane.positions, indices: plane.indices, values: Float32Array.from([0, 0.5, 1, 2]), max: 1 })
    const mesh = object.children[0] as THREE.Mesh
    const c = mesh.geometry.getAttribute('color')
    expect(c.getZ(0)).toBeCloseTo(1) // blue at 0
    expect(c.getX(2)).toBeCloseTo(1) // red at max
    expect(c.getX(3)).toBeCloseTo(1) // clamped above max
    overlay.set(null)
    expect(object.children).toHaveLength(0)
  })
})
