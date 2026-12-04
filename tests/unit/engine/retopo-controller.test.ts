import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { RetopoController, type RetopoClick } from '@/engine/viewport/retopo-controller'
import { createPlane } from '@/geometry/primitives'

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

describe('manual retopology in the viewport', () => {
  it('resolves clicks on the reference and snaps to nearby retopo vertices', () => {
    const plane = createPlane(2, 4)
    const object = new THREE.Mesh(new THREE.BufferGeometry())
    object.updateMatrixWorld()
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
    camera.position.set(0, 5, 0.001)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const canvas = fakeCanvas()
    const clicks: RetopoClick[] = []
    const ctl = new RetopoController({ canvas: canvas as unknown as HTMLCanvasElement, camera: () => camera, objectFor: () => object, worldPerPixel: () => 0.01 })
    const binding = {
      refNodeId: 'ref',
      refPositions: plane.positions,
      refIndices: plane.indices,
      retopo: { positions: Float32Array.from([0, 0.01, 0, 1, 0.01, 0, 1, 0.01, 1]), indices: Uint32Array.from([0, 1, 2]) },
      pending: [[0, 0, 0]] as [number, number, number][],
      tool: () => 'drawQuads' as const,
      xray: true,
      radiusPx: () => 50,
      onClick: (c: RetopoClick) => clicks.push(c),
      onMove: () => {},
    }
    ctl.set(binding)
    expect(object.children).toHaveLength(1)
    // The centre of the screen is the origin: on the plane and on retopo vertex 0.
    canvas.fire('pointerdown', { clientX: 100, clientY: 100 })
    canvas.fire('pointerup', { clientX: 100, clientY: 100 })
    expect(clicks).toHaveLength(1)
    expect(clicks[0]!.vertex).toBe(0)
    expect(clicks[0]!.point![1]).toBeCloseTo(0, 5)
    expect(clicks[0]!.normal![1]).toBeGreaterThan(0.9) // facing the camera
    expect(clicks[0]!.radius).toBeCloseTo(0.5, 5)
    expect(ctl.consumeClick()).toBe(true)
    // Far from any vertex: a plain surface point.
    canvas.fire('pointerdown', { clientX: 60, clientY: 140 })
    canvas.fire('pointerup', { clientX: 60, clientY: 140 })
    expect(clicks[1]!.vertex).toBeNull()
    expect(clicks[1]!.point).not.toBeNull()
    ctl.set(null)
    expect(object.children).toHaveLength(0)
  })

  it('drags a vertex along the surface with "Move vertex"', () => {
    const plane = createPlane(2, 4)
    const object = new THREE.Mesh(new THREE.BufferGeometry())
    object.updateMatrixWorld()
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100)
    camera.position.set(0, 5, 0.001)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const canvas = fakeCanvas()
    const moves: [number, number[]][] = []
    const ctl = new RetopoController({ canvas: canvas as unknown as HTMLCanvasElement, camera: () => camera, objectFor: () => object, worldPerPixel: () => 0.01 })
    ctl.set({
      refNodeId: 'ref', refPositions: plane.positions, refIndices: plane.indices,
      retopo: { positions: Float32Array.from([0, 0.01, 0, 1, 0.01, 0, 1, 0.01, 1]), indices: Uint32Array.from([0, 1, 2]) },
      pending: [], tool: () => 'tweak' as const, xray: true, radiusPx: () => 50,
      onClick: () => {}, onMove: (v, p) => moves.push([v, p]),
    })
    canvas.fire('pointerdown', { clientX: 100, clientY: 100, pointerId: 1, stopImmediatePropagation: () => {} })
    canvas.fire('pointermove', { clientX: 120, clientY: 100, pointerId: 1 })
    canvas.fire('pointerup', { clientX: 120, clientY: 100, pointerId: 1 })
    expect(moves).toHaveLength(1)
    expect(moves[0]![0]).toBe(0)
    expect(moves[0]![1][0]).toBeGreaterThan(0.1) // moved right on screen = +X
    expect(moves[0]![1][1]).toBeCloseTo(0, 5) // on the surface
  })
})
