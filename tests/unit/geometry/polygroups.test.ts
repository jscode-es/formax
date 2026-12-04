import { describe, expect, it } from 'vitest'
import { createPrimitive } from '@/geometry/primitives'
import { polygroupsByAngle, polygroupsByParts, verticesOfGroup } from '@/geometry/sculpt/polygroups'
import { buildSculptMesh } from '@/geometry/sculpt/sculpt-mesh'
import { SculptSession } from '@/geometry/sculpt/session'
import { brushById } from '@/geometry/sculpt/brush'

describe('polygroups', () => {
  it('splits a cube into its 6 faces by angle and keeps a sphere whole', () => {
    const cube = createPrimitive('cube')
    const m = buildSculptMesh(cube.positions, cube.indices)
    expect(polygroupsByAngle(m, 30).count).toBe(6)
    expect(polygroupsByAngle(m, 120).count).toBe(1)
    const sphere = createPrimitive('sphere')
    expect(polygroupsByAngle(buildSculptMesh(sphere.positions, sphere.indices), 30).count).toBe(1)
  })

  it('finds connected parts', () => {
    const a = createPrimitive('cube')
    const n = a.positions.length / 3
    const positions = new Float32Array(a.positions.length * 2)
    positions.set(a.positions)
    for (let i = 0; i < a.positions.length; i += 3) positions.set([a.positions[i]! + 5, a.positions[i + 1]!, a.positions[i + 2]!], a.positions.length + i)
    const indices = new Uint32Array(a.indices.length * 2)
    indices.set(a.indices)
    for (let i = 0; i < a.indices.length; i++) indices[a.indices.length + i] = a.indices[i]! + n
    expect(polygroupsByParts(buildSculptMesh(positions, indices)).count).toBe(2)
  })

  it('limits strokes to the group where they start and masks outside a group', () => {
    const cube = createPrimitive('cube')
    const s = new SculptSession(cube.positions.slice(), cube.indices)
    s.setPolygroups(polygroupsByAngle(s.mesh, 30))
    s.groupLock = true
    const before = s.mesh.positions.slice()
    s.beginStroke(0)
    const group = s.lastGroup
    const inside = verticesOfGroup(s.mesh, s.polygroups!, group)
    const brush = brushById('inflate')!
    s.applyDab(brush, { center: [0, 0, 0], normal: [0, 1, 0], pressure: 1 }, { radius: 5, strength: 1, hardness: 0, invert: false, useMask: true })
    s.endStroke()
    let movedOutside = 0
    let movedInside = 0
    for (let v = 0; v < s.mesh.vertexCount; v++) {
      const moved = Math.abs(s.mesh.positions[v * 3]! - before[v * 3]!) + Math.abs(s.mesh.positions[v * 3 + 1]! - before[v * 3 + 1]!) + Math.abs(s.mesh.positions[v * 3 + 2]! - before[v * 3 + 2]!) > 1e-6
      if (moved && !inside[v]) movedOutside++
      if (moved && inside[v]) movedInside++
    }
    expect(movedOutside).toBe(0)
    expect(movedInside).toBeGreaterThan(0)

    s.maskOutsideGroup(group)
    for (let v = 0; v < s.mesh.vertexCount; v++) expect(s.mesh.mask[v]).toBe(inside[v] ? 0 : 1)
    s.undo()
    expect(s.mesh.mask.every((x) => x === 0)).toBe(true)
  })

  it('saves groups per source triangle and loads them back on a new session', () => {
    const cube = createPrimitive('cube')
    const a = new SculptSession(cube.positions.slice(), cube.indices)
    a.setPolygroups(polygroupsByAngle(a.mesh, 30))
    const saved = a.toSourcePolygroups(cube.indices.length / 3)!
    expect(saved).toHaveLength(cube.indices.length / 3)
    expect(new Set(saved).size).toBe(6)
    const b = new SculptSession(cube.positions.slice(), cube.indices)
    expect(b.loadSourcePolygroups(saved, cube.indices.length / 3)).toBe(true)
    expect(b.polygroups!.count).toBe(6)
    expect(Array.from(b.polygroups!.ids)).toEqual(Array.from(a.polygroups!.ids))
    expect(b.loadSourcePolygroups(saved.slice(1), cube.indices.length / 3)).toBe(false)
  })

  it('paints a new group by hand and Ctrl paints group 0 back', () => {
    const sphere = createPrimitive('sphere')
    const s = new SculptSession(sphere.positions.slice(), sphere.indices)
    const brush = brushById('polygroupPaint')!
    const before = s.mesh.positions.slice()
    s.beginStroke(0)
    s.applyDab(brush, { center: [0, 0.5, 0], normal: [0, 1, 0], pressure: 1 }, { radius: 0.3, strength: 1, hardness: 0.5, invert: false, useMask: true })
    s.endStroke()
    expect(s.groupsPainted).toBe(true)
    expect(s.polygroups!.count).toBe(2)
    const painted = Array.from(s.polygroups!.ids).filter((g) => g === 1).length
    expect(painted).toBeGreaterThan(0)
    expect(painted).toBeLessThan(s.mesh.triangleCount)
    expect(s.showPolygroups).toBe(true)
    expect(Array.from(s.mesh.positions)).toEqual(Array.from(before)) // geometry untouched
    s.beginStroke(0)
    s.applyDab(brush, { center: [0, 0.5, 0], normal: [0, 1, 0], pressure: 1 }, { radius: 0.3, strength: 1, hardness: 0.5, invert: true, useMask: true })
    s.endStroke()
    expect(Array.from(s.polygroups!.ids).filter((g) => g === 1).length).toBe(0)
  })
})
