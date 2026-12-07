import * as THREE from 'three'

/**
 * FBX 7.4 ASCII writer (B3.4): three.js has no FBX exporter. Writes the hierarchy (groups as
 * Null models, meshes as Mesh models with their local transform), triangle geometry with
 * per-corner normals, UVs and vertex colours, per-triangle material indices for multi-material
 * meshes, and Phong materials with their base colour, opacity and emission. Units are metres
 * (UnitScaleFactor 100 = centimetres per unit), Y up. Not written: textures, skeletons, animation.
 */

let nextId = 0
const id = () => 1_000_000_000 + ++nextId

const num = (v: number) => {
  if (!Number.isFinite(v)) return '0'
  const r = Math.abs(v) < 1e-12 ? 0 : v
  return Number.isInteger(r) ? String(r) : r.toPrecision(9).replace(/\.?0+$/, '').replace(/\.?0+e/, 'e')
}
const list = (values: ArrayLike<number>) => Array.from(values, num).join(',')
const str = (s: string) => `"${s.replace(/"/g, "'").replace(/[\r\n]/g, ' ')}"`

interface Out {
  objects: string[]
  connections: string[]
  counts: { model: number; geometry: number; material: number }
}

function transformProps(o: THREE.Object3D): string {
  // FBX's default rotation order (eEulerXYZ) applies X first: three's Euler 'ZYX' is that matrix.
  const e = new THREE.Euler().setFromQuaternion(o.quaternion, 'ZYX')
  const deg = THREE.MathUtils.RAD2DEG
  return [
    `\t\t\tP: "Lcl Translation", "Lcl Translation", "", "A",${list([o.position.x, o.position.y, o.position.z])}`,
    `\t\t\tP: "Lcl Rotation", "Lcl Rotation", "", "A",${list([e.x * deg, e.y * deg, e.z * deg])}`,
    `\t\t\tP: "Lcl Scaling", "Lcl Scaling", "", "A",${list([o.scale.x, o.scale.y, o.scale.z])}`,
  ].join('\n')
}

function writeMaterial(m: THREE.Material, out: Out, cache: Map<THREE.Material, number>): number {
  const cached = cache.get(m)
  if (cached) return cached
  const mid = id()
  cache.set(m, mid)
  const std = m as THREE.MeshStandardMaterial
  const c = std.color ?? new THREE.Color(1, 1, 1)
  const em = std.emissive ?? new THREE.Color(0, 0, 0)
  const opacity = m.transparent ? m.opacity : 1
  out.objects.push(
    [
      `\tMaterial: ${mid}, "Material::${(m.name || 'Material').replace(/"/g, "'")}", "" {`,
      '\t\tVersion: 102',
      '\t\tShadingModel: "phong"',
      '\t\tMultiLayer: 0',
      '\t\tProperties70:  {',
      `\t\t\tP: "DiffuseColor", "Color", "", "A",${list([c.r, c.g, c.b])}`,
      '\t\t\tP: "DiffuseFactor", "Number", "", "A",1',
      `\t\t\tP: "EmissiveColor", "Color", "", "A",${list([em.r, em.g, em.b])}`,
      `\t\t\tP: "EmissiveFactor", "Number", "", "A",${num(std.emissiveIntensity ?? 1)}`,
      `\t\t\tP: "TransparencyFactor", "Number", "", "A",${num(1 - opacity)}`,
      `\t\t\tP: "Opacity", "double", "Number", "",${num(opacity)}`,
      `\t\t\tP: "Shininess", "double", "Number", "",${num(Math.max(0, (1 - (std.roughness ?? 0.5)) * 100))}`,
      '\t\t}',
      '\t}',
    ].join('\n'),
  )
  out.counts.material++
  return mid
}

function writeGeometry(mesh: THREE.Mesh, name: string, out: Out): number | null {
  const g = mesh.geometry as THREE.BufferGeometry
  const pos = g.getAttribute('position')
  if (!pos || pos.count === 0) return null
  const index = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i)
  const triCount = Math.floor(index.length / 3)
  if (!triCount) return null
  const gid = id()
  const verts = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) verts.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3)
  // The last index of each polygon is stored as -(i + 1).
  const polys = index.slice(0, triCount * 3).map((v, k) => (k % 3 === 2 ? -v - 1 : v))
  const lines = [
    `\tGeometry: ${gid}, "Geometry::${name}", "Mesh" {`,
    `\t\tVertices: *${verts.length} {\n\t\t\ta: ${list(verts)}\n\t\t}`,
    `\t\tPolygonVertexIndex: *${polys.length} {\n\t\t\ta: ${polys.join(',')}\n\t\t}`,
    '\t\tGeometryVersion: 124',
  ]
  const layers: string[] = []
  const normal = g.getAttribute('normal')
  if (normal) {
    const n: number[] = []
    for (let k = 0; k < triCount * 3; k++) n.push(normal.getX(index[k]!), normal.getY(index[k]!), normal.getZ(index[k]!))
    lines.push(
      [
        '\t\tLayerElementNormal: 0 {',
        '\t\t\tVersion: 101',
        '\t\t\tName: ""',
        '\t\t\tMappingInformationType: "ByPolygonVertex"',
        '\t\t\tReferenceInformationType: "Direct"',
        `\t\t\tNormals: *${n.length} {\n\t\t\t\ta: ${list(n)}\n\t\t\t}`,
        '\t\t}',
      ].join('\n'),
    )
    layers.push('LayerElementNormal')
  }
  const color = g.getAttribute('color')
  if (color && color.itemSize >= 3) {
    const c: number[] = []
    for (let i = 0; i < color.count; i++) c.push(color.getX(i), color.getY(i), color.getZ(i), color.itemSize > 3 ? color.getW(i) : 1)
    lines.push(
      [
        '\t\tLayerElementColor: 0 {',
        '\t\t\tVersion: 101',
        '\t\t\tName: "Col"',
        '\t\t\tMappingInformationType: "ByPolygonVertex"',
        '\t\t\tReferenceInformationType: "IndexToDirect"',
        `\t\t\tColors: *${c.length} {\n\t\t\t\ta: ${list(c)}\n\t\t\t}`,
        `\t\t\tColorIndex: *${triCount * 3} {\n\t\t\t\ta: ${index.slice(0, triCount * 3).join(',')}\n\t\t\t}`,
        '\t\t}',
      ].join('\n'),
    )
    layers.push('LayerElementColor')
  }
  const uv = g.getAttribute('uv')
  if (uv) {
    const u: number[] = []
    for (let i = 0; i < uv.count; i++) u.push(uv.getX(i), uv.getY(i))
    lines.push(
      [
        '\t\tLayerElementUV: 0 {',
        '\t\t\tVersion: 101',
        '\t\t\tName: "UVMap"',
        '\t\t\tMappingInformationType: "ByPolygonVertex"',
        '\t\t\tReferenceInformationType: "IndexToDirect"',
        `\t\t\tUV: *${u.length} {\n\t\t\t\ta: ${list(u)}\n\t\t\t}`,
        `\t\t\tUVIndex: *${triCount * 3} {\n\t\t\t\ta: ${index.slice(0, triCount * 3).join(',')}\n\t\t\t}`,
        '\t\t}',
      ].join('\n'),
    )
    layers.push('LayerElementUV')
  }
  // Material per triangle when the mesh has groups (multi-material), else one for all.
  const groups = Array.isArray(mesh.material) && g.groups.length ? g.groups : null
  const mats: number[] = []
  if (groups) {
    const perTri = new Array<number>(triCount).fill(0)
    for (const grp of groups) for (let k = Math.floor(grp.start / 3); k < Math.min(triCount, Math.floor((grp.start + grp.count) / 3)); k++) perTri[k] = grp.materialIndex ?? 0
    mats.push(...perTri)
  }
  lines.push(
    [
      '\t\tLayerElementMaterial: 0 {',
      '\t\t\tVersion: 101',
      '\t\t\tName: ""',
      `\t\t\tMappingInformationType: "${groups ? 'ByPolygon' : 'AllSame'}"`,
      '\t\t\tReferenceInformationType: "IndexToDirect"',
      `\t\t\tMaterials: *${groups ? mats.length : 1} {\n\t\t\t\ta: ${groups ? mats.join(',') : '0'}\n\t\t\t}`,
      '\t\t}',
    ].join('\n'),
  )
  layers.push('LayerElementMaterial')
  lines.push(['\t\tLayer: 0 {', '\t\t\tVersion: 100', ...layers.map((t) => `\t\t\tLayerElement:  {\n\t\t\t\tType: "${t}"\n\t\t\t\tTypedIndex: 0\n\t\t\t}`), '\t\t}'].join('\n'))
  lines.push('\t}')
  out.objects.push(lines.join('\n'))
  out.counts.geometry++
  return gid
}

function writeModel(o: THREE.Object3D, parent: number, out: Out, materials: Map<THREE.Material, number>): void {
  if (!o.visible || o.userData.formaxHelper) return
  const isMesh = o instanceof THREE.Mesh && !(o instanceof THREE.Points)
  const name = (o.name || (isMesh ? 'Mesh' : 'Group')).replace(/"/g, "'")
  const mid = id()
  out.objects.push(
    [
      `\tModel: ${mid}, "Model::${name}", "${isMesh ? 'Mesh' : 'Null'}" {`,
      '\t\tVersion: 232',
      '\t\tProperties70:  {',
      '\t\t\tP: "RotationOrder", "enum", "", "",0',
      transformProps(o),
      '\t\t}',
      '\t\tShading: T',
      '\t\tCulling: "CullingOff"',
      '\t}',
    ].join('\n'),
  )
  out.counts.model++
  out.connections.push(`\tC: "OO",${mid},${parent}`)
  if (isMesh) {
    const mesh = o as THREE.Mesh
    const gid = writeGeometry(mesh, name, out)
    if (gid) out.connections.push(`\tC: "OO",${gid},${mid}`)
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) out.connections.push(`\tC: "OO",${writeMaterial(m, out, materials)},${mid}`)
  }
  for (const c of o.children) writeModel(c, mid, out, materials)
}

/** FBX ASCII text for the children of `root` (root itself is the FBX scene root). */
export function writeFbx(root: THREE.Object3D): string {
  nextId = 0
  const out: Out = { objects: [], connections: [], counts: { model: 0, geometry: 0, material: 0 } }
  const materials = new Map<THREE.Material, number>()
  for (const c of root.children) writeModel(c, 0, out, materials)
  const { model, geometry, material } = out.counts
  const types = [
    ['GlobalSettings', 1],
    ['Model', model],
    ['Geometry', geometry],
    ['Material', material],
  ].filter(([, n]) => (n as number) > 0)
  return [
    '; FBX 7.4.0 project file',
    '; Created by ForMax',
    '',
    'FBXHeaderExtension:  {',
    '\tFBXHeaderVersion: 1003',
    '\tFBXVersion: 7400',
    '\tCreator: "ForMax"',
    '}',
    'GlobalSettings:  {',
    '\tVersion: 1000',
    '\tProperties70:  {',
    '\t\tP: "UpAxis", "int", "Integer", "",1',
    '\t\tP: "UpAxisSign", "int", "Integer", "",1',
    '\t\tP: "FrontAxis", "int", "Integer", "",2',
    '\t\tP: "FrontAxisSign", "int", "Integer", "",1',
    '\t\tP: "CoordAxis", "int", "Integer", "",0',
    '\t\tP: "CoordAxisSign", "int", "Integer", "",1',
    '\t\tP: "OriginalUpAxis", "int", "Integer", "",1',
    '\t\tP: "OriginalUpAxisSign", "int", "Integer", "",1',
    '\t\tP: "UnitScaleFactor", "double", "Number", "",100',
    '\t\tP: "OriginalUnitScaleFactor", "double", "Number", "",100',
    '\t}',
    '}',
    'Definitions:  {',
    '\tVersion: 100',
    `\tCount: ${types.reduce((n, [, c]) => n + (c as number), 0)}`,
    ...types.map(([t, c]) => `\tObjectType: ${str(t as string)} {\n\t\tCount: ${c}\n\t}`),
    '}',
    'Objects:  {',
    ...out.objects,
    '}',
    'Connections:  {',
    ...out.connections,
    '}',
    '',
  ].join('\n')
}
