import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { addSkeleton, bindSkin, setSkinWeights } from '@/core/commands/rig-commands'
import { addPrimitive } from '@/core/commands/scene-commands'
import { createProject } from '@/core/project/factory'
import { worldMatrix } from '@/core/project/world'
import { invert, transformPositions } from '@/geometry/mesh/transform'
import { WeightSession } from '@/geometry/rig/weight-paint'
import { computeSkinWeights } from '@/geometry/rig/weights'
import { SceneSync } from '@/engine/scene/scene-sync'
import { WeightPaintController, type WeightBinding } from '@/engine/viewport/weight-paint-controller'

function rigged() {
  const cyl = addPrimitive('cylinder', 'Brazo')
  let scene = cyl.apply(createProject().scene)
  const meshId = cyl.selectAfter![0]!
  const sk = addSkeleton('E', [
    { name: 'A', parent: null, head: [0, 0, 0], tail: [0, 0.5, 0] },
    { name: 'B', parent: 'A', head: [0, 0.5, 0], tail: [0, 1, 0] },
  ])
  scene = sk.apply(scene)
  const boneIds = Object.values(scene.nodes).filter((n) => n.kind === 'bone').map((n) => n.id)
  const node = scene.nodes[meshId]!
  const mesh = node.kind === 'mesh' ? scene.meshes[node.meshId]! : null!
  const world = worldMatrix(scene, meshId)
  const bones = boneIds.map((id) => {
    const m = worldMatrix(scene, id)
    return { m, head: [m[12]!, m[13]!, m[14]!] as [number, number, number], tail: [m[12]! + m[4]! * 0.5, m[13]! + m[5]! * 0.5, m[14]! + m[6]! * 0.5] as [number, number, number] }
  })
  const inverseBind = new Float32Array(bones.length * 16)
  bones.forEach((b, i) => inverseBind.set(invert(b.m)!, i * 16))
  const { joints, weights } = computeSkinWeights(transformPositions(mesh.positions, world), mesh.indices, bones)
  scene = bindSkin(meshId, { armatureId: sk.selectAfter![0]!, bones: boneIds, inverseBind, bindMatrix: Float32Array.from(world), joints, weights }, 'skin1').apply(scene)
  return { scene, meshId, mesh, boneIds }
}

/** Canvas stand-in that records listeners and dispatches pointer events to them. */
function fakeCanvas() {
  const listeners = new Map<string, ((e: unknown) => void)[]>()
  return {
    addEventListener: (t: string, f: (e: unknown) => void) => listeners.set(t, [...(listeners.get(t) ?? []), f]),
    removeEventListener: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    hasPointerCapture: () => true,
    fire: (t: string, e: Record<string, unknown>) => {
      for (const f of listeners.get(t) ?? []) f({ button: 0, pointerId: 1, pointerType: 'mouse', stopImmediatePropagation: () => {}, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...e })
    },
  }
}

describe('weight painting in the viewport', () => {
  it('paints the bone under the cursor, shows it as a heat map and updates the skin live', () => {
    const { scene, meshId, mesh, boneIds } = rigged()
    const root = new THREE.Scene()
    const sync = new SceneSync(root)
    sync.update(scene)
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100)
    // The cylinder spans y 0…1 in the world (rest −0.5…0.5, two rings); aim near its bottom.
    camera.position.set(0, 0.1, 5)
    camera.lookAt(0, 0.1, 0)
    camera.updateMatrixWorld()
    const canvas = fakeCanvas()
    const skin = scene.skins!.skin1!
    const session = new WeightSession(mesh.positions, mesh.indices, skin.joints, skin.weights, Int32Array.from([-1, 0]))
    let strokes = 0
    let sampled = -1
    const binding: WeightBinding = {
      nodeId: meshId,
      session,
      bone: () => 1,
      brush: () => ({ mode: 'add', radiusPx: 30, strength: 1, hardness: 0.9 }),
      onStroke: () => strokes++,
      onSample: (b) => (sampled = b),
    }
    const ctl = new WeightPaintController({ canvas: canvas as unknown as HTMLCanvasElement, scene: root, camera: () => camera, controls: { enabled: true }, objectFor: (id) => sync.objectFor(id), worldPerPixel: () => 0.01 })
    ctl.set(binding)
    const obj = sync.objectFor(meshId) as THREE.SkinnedMesh
    expect(obj.material).toBeInstanceOf(THREE.MeshLambertMaterial)
    const colors = obj.geometry.getAttribute('color')
    expect(colors.count).toBe(session.vertexCount)
    // Bone B has (almost) no weight on the bottom ring; paint its front vertex (rest 0, −0.5, 0.5).
    let low = 0
    for (let v = 0; v < session.vertexCount; v++) {
      const d = (u: number) => Math.hypot(mesh.positions[u * 3]!, mesh.positions[u * 3 + 1]! + 0.5, mesh.positions[u * 3 + 2]! - 0.5)
      if (d(v) < d(low)) low = v
    }
    const before = session.weightOf(low, 1)
    canvas.fire('pointerdown', { clientX: 100, clientY: 100 })
    canvas.fire('pointerup', { clientX: 100, clientY: 100 })
    expect(strokes).toBe(1)
    expect(session.weightOf(low, 1)).toBeGreaterThan(before + 0.3)
    // Heat map: red channel grows with the weight; the skin attribute follows.
    expect(colors.getX(low)).toBeGreaterThan(0.3)
    const sw = obj.geometry.getAttribute('skinWeight')
    const si = obj.geometry.getAttribute('skinIndex')
    let w = 0
    for (let k = 0; k < 4; k++) if (si.getComponent(low, k) === 1) w += sw.getComponent(low, k)
    expect(w).toBeCloseTo(session.weightOf(low, 1), 5)
    // Shift + click samples the strongest bone; the selection click is swallowed once.
    expect(ctl.consumeStroke()).toBe(true)
    canvas.fire('pointerdown', { clientX: 100, clientY: 100, shiftKey: true })
    expect(sampled).toBe(1)
    // Commit: the document gets the painted weights in one command.
    const next = setSkinWeights('skin1', session.joints, session.weights).apply(scene)
    expect(next.skins!.skin1!.weights).not.toBe(scene.skins!.skin1!.weights)
    expect(Array.from(next.skins!.skin1!.weights)).toEqual(Array.from(session.weights))
    expect(boneIds).toHaveLength(2)
    ctl.set(null)
    expect(obj.geometry.getAttribute('color')).toBeUndefined()
  })
})
