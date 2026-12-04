import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { composeTRS, invert, multiply, transformPositions } from '@/geometry/mesh/transform'
import { createCube, createSphere } from '@/geometry/primitives'
import { printChecks } from '@/geometry/print/print-checks'

const opts = { minThickness: 0.0008, overhangAngle: 45 }

describe('composeTRS', () => {
  it('matches Three.js compose (Euler XYZ)', () => {
    const trs = { position: [1, -2, 3] as [number, number, number], rotation: [0.3, -1.1, 2.2] as [number, number, number], scale: [2, 0.5, 1.5] as [number, number, number] }
    const three = new THREE.Matrix4().compose(
      new THREE.Vector3(...trs.position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...trs.rotation, 'XYZ')),
      new THREE.Vector3(...trs.scale),
    )
    const ours = composeTRS(trs)
    three.elements.forEach((v, i) => expect(Math.abs(v - ours[i]!)).toBeLessThan(1e-9))
    const parent = composeTRS({ position: [0, 1, 0], rotation: [0, Math.PI / 2, 0], scale: [1, 1, 1] })
    const p = transformPositions(new Float32Array([1, 0, 0]), multiply(parent, composeTRS({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [2, 2, 2] })))
    expect(Math.abs(p[0]!)).toBeLessThan(1e-6)
    expect(p[1]).toBeCloseTo(1)
    expect(p[2]).toBeCloseTo(-2)
  })
})

describe('invert', () => {
  it('m × m⁻¹ is the identity', () => {
    const m = composeTRS({ position: [1, -2, 3], rotation: [0.4, 1.2, -0.7], scale: [2, 0.5, 3] })
    const id = multiply(m, invert(m)!)
    for (let i = 0; i < 16; i++) expect(Math.abs(id[i]! - (i % 5 === 0 ? 1 : 0))).toBeLessThan(1e-9)
  })
})

describe('printChecks', () => {
  it('a 1 m cube on the plate needs no supports and has thick walls', () => {
    const r = printChecks(createCube(1), opts)
    expect(r.overhangTriangles).toBe(0)
    expect(r.thinSamples).toBe(0)
    expect(r.minY).toBeCloseTo(-0.5)
  })

  it('finds a thin slab', () => {
    const cube = createCube(1)
    const slab = { ...cube, positions: transformPositions(cube.positions, composeTRS({ position: [0, 0, 0], rotation: [0, 0, 0], scale: [0.05, 0.0004, 0.05] })) }
    const r = printChecks(slab, opts)
    expect(r.thinSamples).toBeGreaterThan(0)
    expect(r.thinnest).not.toBeNull()
    expect(r.thinnest!).toBeLessThan(0.0005)
  })

  it('the underside of a sphere needs support', () => {
    const r = printChecks(createSphere(0.5, 32, 16), opts)
    expect(r.overhangRatio).toBeGreaterThan(0.05)
    expect(r.overhangRatio).toBeLessThan(0.5)
  })
})
