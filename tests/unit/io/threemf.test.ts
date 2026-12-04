import { describe, expect, it } from 'vitest'
import { createCube } from '@/geometry/primitives'
import { write3mf } from '@/io/exporters/threemf'
import { crc32 } from '@/io/zip/store-zip'

/** Reads a STORE zip back (enough to check our own writer). */
function readZip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const files = new Map<string, string>()
  let at = 0
  while (view.getUint32(at, true) === 0x04034b50) {
    const crc = view.getUint32(at + 14, true)
    const size = view.getUint32(at + 18, true)
    const nameLen = view.getUint16(at + 26, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLen))
    const data = bytes.subarray(at + 30 + nameLen, at + 30 + nameLen + size)
    expect(crc32(data)).toBe(crc)
    files.set(name, new TextDecoder().decode(data))
    at += 30 + nameLen + size
  }
  return files
}

describe('3MF export', () => {
  it('crc32 matches the reference value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('writes a valid package with welded, manifold meshes', () => {
    const cube = createCube(10)
    const files = readZip(write3mf([{ name: 'Cube <1>', positions: cube.positions, indices: cube.indices }]))
    expect([...files.keys()]).toEqual(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model'])
    const model = files.get('3D/3dmodel.model')!
    expect(model).toContain('unit="millimeter"')
    expect(model).toContain('name="Cube &#60;1&#62;"')
    // A cube has 24 seam-split vertices but 8 unique corners and 12 triangles.
    expect(model.match(/<vertex /g)).toHaveLength(8)
    expect(model.match(/<triangle /g)).toHaveLength(12)
    expect(model).toContain('<item objectid="1"/>')
  })
})
