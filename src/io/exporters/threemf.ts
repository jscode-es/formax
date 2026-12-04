/**
 * 3MF writer (3D Manufacturing Format core spec): the slicers' native format. One object per
 * mesh, vertices welded (3MF needs manifold meshes, UV seams would split them), units in mm,
 * Z up. Pure: takes world-space triangle data, returns the .3mf archive bytes.
 */
import { createZip } from '../zip/store-zip'

export interface ThreeMfMesh {
  name: string
  /** World-space positions in millimetres, Z up. */
  positions: Float32Array
  indices: Uint32Array
}

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`)
const num = (v: number) => (Math.abs(v) < 1e-9 ? '0' : String(Math.round(v * 1e5) / 1e5))

function weld(m: ThreeMfMesh): { verts: number[]; tris: number[] } {
  const map = new Map<string, number>()
  const verts: number[] = []
  const remap = new Uint32Array(m.positions.length / 3)
  for (let i = 0; i < remap.length; i++) {
    const x = num(m.positions[i * 3]!)
    const y = num(m.positions[i * 3 + 1]!)
    const z = num(m.positions[i * 3 + 2]!)
    const key = `${x} ${y} ${z}`
    let w = map.get(key)
    if (w === undefined) {
      w = verts.length / 3
      map.set(key, w)
      verts.push(Number(x), Number(y), Number(z))
    }
    remap[i] = w
  }
  const tris: number[] = []
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = remap[m.indices[t]!]!
    const b = remap[m.indices[t + 1]!]!
    const c = remap[m.indices[t + 2]!]!
    if (a !== b && b !== c && a !== c) tris.push(a, b, c)
  }
  return { verts, tris }
}

export function write3mf(meshes: ThreeMfMesh[]): Uint8Array {
  const objects: string[] = []
  const items: string[] = []
  meshes.forEach((m, i) => {
    const id = i + 1
    const { verts, tris } = weld(m)
    const v: string[] = []
    for (let k = 0; k < verts.length; k += 3) v.push(`<vertex x="${verts[k]}" y="${verts[k + 1]}" z="${verts[k + 2]}"/>`)
    const t: string[] = []
    for (let k = 0; k < tris.length; k += 3) t.push(`<triangle v1="${tris[k]}" v2="${tris[k + 1]}" v3="${tris[k + 2]}"/>`)
    objects.push(`<object id="${id}" type="model" name="${esc(m.name)}"><mesh><vertices>${v.join('')}</vertices><triangles>${t.join('')}</triangles></mesh></object>`)
    items.push(`<item objectid="${id}"/>`)
  })
  const model =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
    '<metadata name="Application">ForMax</metadata>' +
    `<resources>${objects.join('')}</resources><build>${items.join('')}</build></model>`
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'
  const rels =
    '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'
  const enc = new TextEncoder()
  return createZip([
    { name: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: '3D/3dmodel.model', data: enc.encode(model) },
  ])
}
