import { describe, expect, it } from 'vitest'
import { WebIO } from '@gltf-transform/core'
import { KHRDracoMeshCompression } from '@gltf-transform/extensions'
import * as draco3d from 'draco3dgltf'
import { compressGlbDraco } from '../../../electron/main/services/draco'
import { createPrimitive } from '@/geometry/primitives'

/** A GLB with one indexed mesh (a UV sphere), written by glTF-Transform. */
async function sphereGlb(): Promise<Uint8Array> {
  const { Document } = await import('@gltf-transform/core')
  const doc = new Document()
  const buffer = doc.createBuffer()
  const m = createPrimitive('sphere')
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(m.positions).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(m.indices).setBuffer(buffer))
  const mesh = doc.createMesh('Sphere').addPrimitive(prim)
  doc.createScene().addChild(doc.createNode('Sphere').setMesh(mesh))
  return new WebIO().writeBinary(doc)
}

describe('Draco export', () => {
  it('compresses a GLB with KHR_draco_mesh_compression and it decodes back', async () => {
    const glb = await sphereGlb()
    const out = await compressGlbDraco(glb)
    const text = new TextDecoder().decode(out.subarray(0, 2000))
    expect(text).toContain('KHR_draco_mesh_compression')
    expect(out.byteLength).toBeLessThan(glb.byteLength)
    const io = new WebIO().registerExtensions([KHRDracoMeshCompression]).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() })
    const back = await io.readBinary(out)
    const prim = back.getRoot().listMeshes()[0]!.listPrimitives()[0]!
    expect(prim.getAttribute('POSITION')!.getCount()).toBeGreaterThan(0)
    expect(prim.getIndices()!.getCount()).toBe(createPrimitive('sphere').indices.length)
  }, 60000)
})

describe('Draco import detection', () => {
  it('finds the extension in a compressed GLB and not in a plain one', async () => {
    const { usesDraco } = await import('@/io/importers/import-model')
    const glb = await sphereGlb()
    expect(usesDraco(glb)).toBe(false)
    expect(usesDraco(await compressGlbDraco(glb))).toBe(true)
  }, 60000)
})
