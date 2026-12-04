import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { SeamController, type SeamHit } from '@/engine/viewport/seam-controller'
import { createPlane } from '@/geometry/primitives'
import { seamSegments } from '@/geometry/uv/seams'

function fakeCanvas() {
  const listeners = new Map<string, ((e: unknown) => void)[]>()
  return {
    addEventListener: (t: string, f: (e: unknown) => void) => listeners.set(t, [...(listeners.get(t) ?? []), f]),
    removeEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
    fire: (t: string, e: Record<string, unknown>) => {
      for (const f of listeners.get(t) ?? []) f({ button: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...e })
    },
  }
}

describe('seams in the viewport', () => {
  it('draws the seams on the mesh and turns a click (not a drag) into the nearest edge', () => {
    const plane = createPlane(2, 4) // XZ plane, y = 0, 5 × 5 vertices
    const object = new THREE.Mesh(new THREE.BufferGeometry())
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
    camera.position.set(0.25, 5, 0.01)
    camera.lookAt(0.25, 0, 0)
    camera.updateMatrixWorld()
    const canvas = fakeCanvas()
    const hits: SeamHit[] = []
    let marking = true
    const ctl = new SeamController({ canvas: canvas as unknown as HTMLCanvasElement, camera: () => camera, objectFor: () => object })
    const seams = Uint32Array.from([0, 1])
    ctl.set({ nodeId: 'n', positions: plane.positions, indices: plane.indices, segments: seamSegments({ ...plane, seams }), marking: () => marking, onClick: (h) => hits.push(h) })
    const lines = object.children.find((c) => c instanceof THREE.LineSegments) as THREE.LineSegments
    expect(lines.geometry.getAttribute('position').count).toBe(2)
    // Click at the screen centre: the point (0.25, 0, 0), on the grid line z = 0.
    canvas.fire('pointerdown', { clientX: 100, clientY: 100 })
    canvas.fire('pointerup', { clientX: 100, clientY: 100 })
    expect(hits).toHaveLength(1)
    const p = plane.positions
    const h = hits[0]!
    // The picked edge is horizontal (both ends at z = 0) and contains the clicked point.
    expect(p[h.a * 3 + 2]).toBeCloseTo(0, 5)
    expect(p[h.b * 3 + 2]).toBeCloseTo(0, 5)
    expect(Math.min(p[h.a * 3]!, p[h.b * 3]!)).toBeLessThanOrEqual(0.25)
    expect(Math.max(p[h.a * 3]!, p[h.b * 3]!)).toBeGreaterThanOrEqual(0.25)
    expect(ctl.consumeClick()).toBe(true)
    // A drag orbits: no click.
    canvas.fire('pointerdown', { clientX: 100, clientY: 100 })
    canvas.fire('pointerup', { clientX: 140, clientY: 100 })
    expect(hits).toHaveLength(1)
    // Without the marking tool clicks select as usual.
    marking = false
    canvas.fire('pointerdown', { clientX: 100, clientY: 100 })
    canvas.fire('pointerup', { clientX: 100, clientY: 100 })
    expect(hits).toHaveLength(1)
  })

  it('tints the triangles of the selected UV islands', () => {
    const plane = createPlane(2, 2)
    const object = new THREE.Mesh(new THREE.BufferGeometry())
    const ctl = new SeamController({ canvas: fakeCanvas() as unknown as HTMLCanvasElement, camera: () => new THREE.PerspectiveCamera(), objectFor: () => object })
    ctl.set({ nodeId: 'n', positions: plane.positions, indices: plane.indices, segments: new Float32Array(0), marking: () => false, highlight: Uint32Array.from([0, 3]), onClick: () => {} })
    const tint = object.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh
    expect(tint.visible).toBe(true)
    expect(tint.geometry.getIndex()!.count).toBe(6)
    ctl.set({ nodeId: 'n', positions: plane.positions, indices: plane.indices, segments: new Float32Array(0), marking: () => false, onClick: () => {} })
    expect(tint.visible).toBe(false)
  })
})
