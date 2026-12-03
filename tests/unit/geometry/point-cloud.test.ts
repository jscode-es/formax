import { describe, expect, it } from 'vitest'
import { createPointsNode, createProject } from '@/core/project/factory'
import { addNode, gc, putPointCloud, removeNodes, sceneStats } from '@/core/project/scene-ops'
import { parseProject, serializeProject } from '@/core/project/serialization'
import { importContent, sceneToContent, setPointSize } from '@/core/commands/scene-commands'
import { parseTextPoints } from '@/geometry/points/point-cloud'
import { importModel, plyFaceCount } from '@/io/importers/import-model'

const cloud = { positions: new Float32Array([0, 0, 0, 1, 2, 3]), colors: new Float32Array([1, 0, 0, 0, 1, 0]) }

function sceneWithCloud() {
  const node = createPointsNode('Scan', 'pts1')
  return { node, scene: addNode(putPointCloud(createProject().scene, 'pts1', cloud), node) }
}

describe('text point formats', () => {
  it('parses xyz with 0..255 colours and skips comments / headers', () => {
    const c = parseTextPoints('# scan\n2\n0 0 0 255 0 0\n1,2,3,0,255,0\n')
    expect(Array.from(c.positions)).toEqual([0, 0, 0, 1, 2, 3])
    expect(Array.from(c.colors!)).toEqual([1, 0, 0, 0, 1, 0])
  })
  it('reads .pts colour after intensity and leaves colours out when missing', () => {
    expect(Array.from(parseTextPoints('1 2 3 0.5 0 0 255').colors!)).toEqual([0, 0, 1])
    expect(parseTextPoints('1 2 3\n4 5 6').colors).toBeUndefined()
  })
  it('rejects files without points', () => {
    expect(() => parseTextPoints('hello\nworld')).toThrow()
  })
})

describe('PLY point clouds', () => {
  const ply = (faces: number) =>
    new TextEncoder().encode(
      `ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\n` +
        (faces ? `element face ${faces}\nproperty list uchar int vertex_indices\n` : '') +
        `end_header\n0 0 0 255 0 0\n1 0 0 0 255 0\n0 1 0 0 0 255\n` +
        (faces ? '3 0 1 2\n' : ''),
    )
  it('detects faces in the header', () => {
    expect(plyFaceCount(ply(0))).toBe(0)
    expect(plyFaceCount(ply(1))).toBe(1)
  })
  it('imports a face-less PLY as a points object with colours', async () => {
    const content = await importModel(ply(0), 'scan.ply')
    expect(content.nodes).toHaveLength(1)
    expect(content.nodes[0]!.kind).toBe('points')
    const c = Object.values(content.pointClouds ?? {})[0]!
    expect(c.positions.length).toBe(9)
    expect(c.colors?.[0]).toBeCloseTo(1)
  })
  it('still imports a PLY with faces as a mesh', async () => {
    const content = await importModel(ply(1), 'mesh.ply')
    expect(content.nodes[0]!.kind).toBe('mesh')
  })
  it('imports .xyz files', async () => {
    const content = await importModel(new TextEncoder().encode('0 0 0\n1 1 1\n'), 'pts.xyz')
    expect(content.nodes[0]).toMatchObject({ kind: 'points', name: 'pts' })
  })
})

describe('point clouds in the document', () => {
  it('sets the point size within limits and ignores meshes', () => {
    const { node, scene } = sceneWithCloud()
    const next = setPointSize(node.id, 50).apply(scene)
    expect(next.nodes[node.id]).toMatchObject({ pointSize: 20 })
    expect(setPointSize('missing', 3).apply(scene)).toBe(scene)
  })
  it('counts points in the stats', () => {
    expect(sceneStats(sceneWithCloud().scene).points).toBe(2)
  })
  it('drops orphan clouds when the node is removed', () => {
    const { node, scene } = sceneWithCloud()
    expect(removeNodes(scene, [node.id]).pointClouds).toEqual({})
    expect(gc(scene).pointClouds.pts1).toBe(cloud)
  })
  it('round-trips through the .formax format', () => {
    const { scene } = sceneWithCloud()
    const back = parseProject(serializeProject({ ...createProject('p'), scene }))
    expect(Array.from(back.scene.pointClouds.pts1!.positions)).toEqual([0, 0, 0, 1, 2, 3])
    expect(Array.from(back.scene.pointClouds.pts1!.colors!)).toEqual([1, 0, 0, 0, 1, 0])
  })
  it('re-ids clouds when inserting a scene as content (library)', () => {
    const { scene } = sceneWithCloud()
    const content = sceneToContent(scene)
    const node = content.nodes[0]!
    expect(node.kind).toBe('points')
    const id = node.kind === 'points' ? node.pointsId : ''
    expect(id).not.toBe('pts1')
    const inserted = importContent(content, 'x').apply(createProject().scene)
    expect(inserted.pointClouds[id]).toBe(cloud)
  })
})
