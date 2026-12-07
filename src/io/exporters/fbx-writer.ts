import * as THREE from 'three'

/**
 * FBX 7.4 ASCII writer (B3.4): three.js has no FBX exporter. Writes:
 *  - the hierarchy: groups as Null models, meshes as Mesh models, bones as LimbNode models
 *    (with their Skeleton node attribute), each with its local transform;
 *  - triangle geometry with per-corner normals, UVs (flipped to FBX's bottom-left origin) and
 *    vertex colours, and per-triangle material indices for multi-material meshes;
 *  - Phong materials (base colour, opacity, emission) with their colour, normal and emission maps
 *    embedded (the texture's original file, from `texture.userData.formaxAsset`);
 *  - skins: one Skin deformer per skinned mesh and one Cluster per bone (indexes, weights and the
 *    bone's bind matrix as TransformLink), plus a BindPose;
 *  - animation: one AnimationStack per clip, with translation / rotation (degrees) / scale curves.
 * Units are metres (UnitScaleFactor 100 = centimetres per unit), Y up.
 */

/** FBX time units per second. */
const KTIME = 46186158000

let nextId = 0
const id = () => 1_000_000_000 + ++nextId

const num = (v: number) => {
  if (!Number.isFinite(v)) return '0'
  const r = Math.abs(v) < 1e-12 ? 0 : v
  return Number.isInteger(r) ? String(r) : r.toPrecision(9).replace(/\.?0+$/, '').replace(/\.?0+e/, 'e')
}
const list = (values: ArrayLike<number>) => Array.from(values, num).join(',')
const clean = (s: string) => s.replace(/"/g, "'").replace(/[\r\n]/g, ' ')
const array = (tab: string, label: string, values: ArrayLike<number> | string[]) =>
  `${tab}${label}: *${values.length} {\n${tab}\ta: ${typeof values[0] === 'string' ? (values as string[]).join(',') : list(values as ArrayLike<number>)}\n${tab}}`

function base64(data: Uint8Array): string {
  let s = ''
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000))
  return btoa(s)
}

/** FBX's default rotation order (eEulerXYZ) applies X first: three's Euler 'ZYX' is that matrix. */
function eulerDegrees(q: THREE.Quaternion, prev?: [number, number, number]): [number, number, number] {
  const e = new THREE.Euler().setFromQuaternion(q, 'ZYX')
  const d = [e.x, e.y, e.z].map((v) => v * THREE.MathUtils.RAD2DEG) as [number, number, number]
  if (prev) for (let k = 0; k < 3; k++) d[k] = d[k]! + 360 * Math.round((prev[k]! - d[k]!) / 360)
  return d
}

interface TextureAssetLike {
  name: string
  mime: string
  data: Uint8Array
}

class Writer {
  readonly objects: string[] = []
  readonly connections: string[] = []
  readonly counts = new Map<string, number>()
  readonly models = new Map<THREE.Object3D, number>()
  private readonly materials = new Map<THREE.Material, number>()
  private readonly videos = new Map<TextureAssetLike, number>()
  private readonly skins: { mesh: THREE.SkinnedMesh; geometry: number }[] = []

  count(type: string): void {
    this.counts.set(type, (this.counts.get(type) ?? 0) + 1)
  }

  connect(child: number, parent: number, property?: string): void {
    this.connections.push(property ? `\tC: "OP",${child},${parent}, "${property}"` : `\tC: "OO",${child},${parent}`)
  }

  model(o: THREE.Object3D, parent: number): void {
    if (!o.visible || o.userData.formaxHelper) return
    const isBone = (o as THREE.Bone).isBone === true
    const isMesh = o instanceof THREE.Mesh && !(o instanceof THREE.Points)
    const type = isBone ? 'LimbNode' : isMesh ? 'Mesh' : 'Null'
    const name = clean(o.name || (isMesh ? 'Mesh' : isBone ? 'Bone' : 'Group'))
    const mid = id()
    const r = eulerDegrees(o.quaternion)
    this.objects.push(
      [
        `\tModel: ${mid}, "Model::${name}", "${type}" {`,
        '\t\tVersion: 232',
        '\t\tProperties70:  {',
        '\t\t\tP: "RotationOrder", "enum", "", "",0',
        '\t\t\tP: "InheritType", "enum", "", "",1',
        `\t\t\tP: "Lcl Translation", "Lcl Translation", "", "A",${list(o.position.toArray())}`,
        `\t\t\tP: "Lcl Rotation", "Lcl Rotation", "", "A",${list(r)}`,
        `\t\t\tP: "Lcl Scaling", "Lcl Scaling", "", "A",${list(o.scale.toArray())}`,
        '\t\t}',
        '\t\tShading: T',
        '\t\tCulling: "CullingOff"',
        '\t}',
      ].join('\n'),
    )
    this.count('Model')
    this.models.set(o, mid)
    this.connect(mid, parent)
    if (isBone) {
      const aid = id()
      this.objects.push(`\tNodeAttribute: ${aid}, "NodeAttribute::${name}", "LimbNode" {\n\t\tTypeFlags: "Skeleton"\n\t}`)
      this.count('NodeAttribute')
      this.connect(aid, mid)
    }
    if (isMesh) {
      const mesh = o as THREE.Mesh
      const gid = this.geometry(mesh, name)
      if (gid) {
        this.connect(gid, mid)
        if (mesh instanceof THREE.SkinnedMesh && mesh.skeleton) this.skins.push({ mesh, geometry: gid })
      }
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) this.connect(this.material(m), mid)
    }
    for (const c of o.children) this.model(c, mid)
  }

  private geometry(mesh: THREE.Mesh, name: string): number | null {
    const g = mesh.geometry as THREE.BufferGeometry
    const pos = g.getAttribute('position')
    if (!pos || pos.count === 0) return null
    const index = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i)
    const triCount = Math.floor(index.length / 3)
    if (!triCount) return null
    const corners = index.slice(0, triCount * 3)
    const gid = id()
    const verts = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) verts.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3)
    // The last index of each polygon is stored as -(i + 1).
    const polys = corners.map((v, k) => (k % 3 === 2 ? -v - 1 : v))
    const lines = [`\tGeometry: ${gid}, "Geometry::${name}", "Mesh" {`, array('\t\t', 'Vertices', verts), array('\t\t', 'PolygonVertexIndex', polys), '\t\tGeometryVersion: 124']
    const layers: string[] = []
    const element = (type: string, body: string[]) => {
      lines.push([`\t\t${type}: 0 {`, '\t\t\tVersion: 101', ...body, '\t\t}'].join('\n'))
      layers.push(type)
    }
    const normal = g.getAttribute('normal')
    if (normal) {
      const n: number[] = []
      for (const v of corners) n.push(normal.getX(v), normal.getY(v), normal.getZ(v))
      element('LayerElementNormal', ['\t\t\tName: ""', '\t\t\tMappingInformationType: "ByPolygonVertex"', '\t\t\tReferenceInformationType: "Direct"', array('\t\t\t', 'Normals', n)])
    }
    const color = g.getAttribute('color')
    if (color && color.itemSize >= 3) {
      const c: number[] = []
      for (let i = 0; i < color.count; i++) c.push(color.getX(i), color.getY(i), color.getZ(i), color.itemSize > 3 ? color.getW(i) : 1)
      element('LayerElementColor', ['\t\t\tName: "Col"', '\t\t\tMappingInformationType: "ByPolygonVertex"', '\t\t\tReferenceInformationType: "IndexToDirect"', array('\t\t\t', 'Colors', c), array('\t\t\t', 'ColorIndex', corners)])
    }
    const uv = g.getAttribute('uv')
    if (uv) {
      // Our UVs follow glTF (origin at the image's top-left); FBX's origin is bottom-left.
      const u: number[] = []
      for (let i = 0; i < uv.count; i++) u.push(uv.getX(i), 1 - uv.getY(i))
      element('LayerElementUV', ['\t\t\tName: "UVMap"', '\t\t\tMappingInformationType: "ByPolygonVertex"', '\t\t\tReferenceInformationType: "IndexToDirect"', array('\t\t\t', 'UV', u), array('\t\t\t', 'UVIndex', corners)])
    }
    // Material per triangle when the mesh has groups (multi-material), else one for all.
    const groups = Array.isArray(mesh.material) && g.groups.length ? g.groups : null
    const perTri = new Array<number>(groups ? triCount : 1).fill(0)
    if (groups) for (const grp of groups) for (let k = Math.floor(grp.start / 3); k < Math.min(triCount, Math.floor((grp.start + grp.count) / 3)); k++) perTri[k] = grp.materialIndex ?? 0
    element('LayerElementMaterial', ['\t\t\tName: ""', `\t\t\tMappingInformationType: "${groups ? 'ByPolygon' : 'AllSame'}"`, '\t\t\tReferenceInformationType: "IndexToDirect"', array('\t\t\t', 'Materials', perTri)])
    lines.push(['\t\tLayer: 0 {', '\t\t\tVersion: 100', ...layers.map((t) => `\t\t\tLayerElement:  {\n\t\t\t\tType: "${t}"\n\t\t\t\tTypedIndex: 0\n\t\t\t}`), '\t\t}'].join('\n'))
    lines.push('\t}')
    this.objects.push(lines.join('\n'))
    this.count('Geometry')
    return gid
  }

  private material(m: THREE.Material): number {
    const cached = this.materials.get(m)
    if (cached) return cached
    const mid = id()
    this.materials.set(m, mid)
    const std = m as THREE.MeshStandardMaterial
    const c = std.color ?? new THREE.Color(1, 1, 1)
    const em = std.emissive ?? new THREE.Color(0, 0, 0)
    const opacity = m.transparent ? m.opacity : 1
    this.objects.push(
      [
        `\tMaterial: ${mid}, "Material::${clean(m.name || 'Material')}", "" {`,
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
    this.count('Material')
    const maps: [THREE.Texture | null | undefined, string][] = [
      [std.map, 'DiffuseColor'],
      [std.normalMap, 'NormalMap'],
      [std.emissiveMap, 'EmissiveColor'],
    ]
    for (const [texture, property] of maps) {
      const asset = texture?.userData?.formaxAsset as TextureAssetLike | undefined
      if (asset?.data?.length) this.connect(this.texture(asset), mid, property)
    }
    return mid
  }

  /** A Texture object and the embedded Video (image file) it shows, once per image. */
  private texture(asset: TextureAssetLike): number {
    const ext = asset.mime.includes('jpeg') ? 'jpg' : asset.mime.split('/')[1] ?? 'png'
    const file = clean(/\.[a-z0-9]+$/i.test(asset.name) ? asset.name : `${asset.name}.${ext}`)
    let vid = this.videos.get(asset)
    if (!vid) {
      vid = id()
      this.videos.set(asset, vid)
      this.objects.push(
        [
          `\tVideo: ${vid}, "Video::${file}", "Clip" {`,
          '\t\tType: "Clip"',
          '\t\tProperties70:  {',
          `\t\t\tP: "Path", "KString", "XRefUrl", "", "${file}"`,
          '\t\t}',
          '\t\tUseMipMap: 0',
          `\t\tFilename: "${file}"`,
          `\t\tRelativeFilename: "${file}"`,
          `\t\tContent: ,\n\t\t\t"${base64(asset.data)}"`,
          '\t}',
        ].join('\n'),
      )
      this.count('Video')
    }
    const tid = id()
    this.objects.push(
      [
        `\tTexture: ${tid}, "Texture::${file}", "" {`,
        '\t\tType: "TextureVideoClip"',
        '\t\tVersion: 202',
        `\t\tTextureName: "Texture::${file}"`,
        `\t\tMedia: "Video::${file}"`,
        `\t\tFileName: "${file}"`,
        `\t\tRelativeFilename: "${file}"`,
        '\t\tModelUVTranslation: 0,0',
        '\t\tModelUVScaling: 1,1',
        '\t\tTexture_Alpha_Source: "None"',
        '\t\tCropping: 0,0,0,0',
        '\t}',
      ].join('\n'),
    )
    this.count('Texture')
    this.connect(vid, tid)
    return tid
  }

  /** Skin deformers, clusters and the bind pose, once every bone has a model. */
  skinning(): void {
    if (!this.skins.length) return
    const pose: string[] = []
    const posed = new Set<number>()
    const poseNode = (model: number, m: THREE.Matrix4) => {
      if (posed.has(model)) return
      posed.add(model)
      pose.push(`\t\tPoseNode:  {\n\t\t\tNode: ${model}\n${array('\t\t\t', 'Matrix', m.elements)}\n\t\t}`)
    }
    for (const { mesh, geometry } of this.skins) {
      const g = mesh.geometry as THREE.BufferGeometry
      const index = g.getAttribute('skinIndex')
      const weight = g.getAttribute('skinWeight')
      if (!index || !weight) continue
      const sid = id()
      this.objects.push(`\tDeformer: ${sid}, "Deformer::${clean(mesh.name || 'Skin')}", "Skin" {\n\t\tVersion: 101\n\t\tLink_DeformAcuracy: 50\n\t}`)
      this.count('Deformer')
      this.connect(sid, geometry)
      // Bone k's bind matrix in the file's space: the mesh as it is now, undoing the bind matrix.
      mesh.updateWorldMatrix(true, false)
      const meshWorld = mesh.matrixWorld.clone()
      const toFile = meshWorld.clone().multiply(mesh.bindMatrixInverse)
      const meshModel = this.models.get(mesh)
      if (meshModel) poseNode(meshModel, meshWorld)
      mesh.skeleton.bones.forEach((bone, k) => {
        const boneModel = this.models.get(bone)
        if (!boneModel) return
        const indexes: number[] = []
        const weights: number[] = []
        for (let v = 0; v < index.count; v++) {
          for (let c = 0; c < 4; c++) {
            if (index.getComponent(v, c) === k && weight.getComponent(v, c) > 0) {
              indexes.push(v)
              weights.push(weight.getComponent(v, c))
            }
          }
        }
        const inverse = mesh.skeleton.boneInverses[k] ?? new THREE.Matrix4()
        const link = toFile.clone().multiply(inverse.clone().invert())
        const cid = id()
        this.objects.push(
          [
            `\tDeformer: ${cid}, "SubDeformer::${clean(bone.name || `Bone ${k}`)}", "Cluster" {`,
            '\t\tVersion: 100',
            '\t\tUserData: "", ""',
            array('\t\t', 'Indexes', indexes),
            array('\t\t', 'Weights', weights),
            // As Blender writes it: the mesh in the bone's bind space.
            array('\t\t', 'Transform', link.clone().invert().multiply(meshWorld).elements),
            array('\t\t', 'TransformLink', link.elements),
            '\t}',
          ].join('\n'),
        )
        this.count('Deformer')
        this.connect(cid, sid)
        this.connect(boneModel, cid)
        poseNode(boneModel, link)
      })
    }
    if (!pose.length) return
    this.objects.push(
      [`\tPose: ${id()}, "Pose::BIND_POSES", "BindPose" {`, '\t\tType: "BindPose"', '\t\tVersion: 100', `\t\tNbPoseNodes: ${pose.length}`, ...pose, '\t}'].join('\n'),
    )
    this.count('Pose')
  }

  /** One animation stack per clip; tracks name their object by uuid (export-model's clips). */
  animation(root: THREE.Object3D, clips: readonly THREE.AnimationClip[]): void {
    const byUuid = new Map<string, THREE.Object3D>()
    root.traverse((o) => byUuid.set(o.uuid, o))
    for (const clip of clips) {
      const stack = id()
      const layer = id()
      const stop = Math.round(clip.duration * KTIME)
      this.objects.push(
        [
          `\tAnimationStack: ${stack}, "AnimStack::${clean(clip.name || 'Animation')}", "" {`,
          '\t\tProperties70:  {',
          `\t\t\tP: "LocalStop", "KTime", "Time", "",${stop}`,
          `\t\t\tP: "ReferenceStop", "KTime", "Time", "",${stop}`,
          '\t\t}',
          '\t}',
          `\tAnimationLayer: ${layer}, "AnimLayer::BaseLayer", "" {\n\t}`,
        ].join('\n'),
      )
      this.count('AnimationStack')
      this.count('AnimationLayer')
      this.connect(layer, stack)
      for (const track of clip.tracks) {
        const [uuid, prop] = track.name.split('.') as [string, string]
        const object = byUuid.get(uuid)
        const model = object ? this.models.get(object) : undefined
        if (!model) continue
        const times = Array.from(track.times)
        const values: [number, number, number][] = []
        if (prop === 'quaternion') {
          const q = new THREE.Quaternion()
          for (let i = 0; i < times.length; i++) {
            q.fromArray(track.values, i * 4)
            values.push(eulerDegrees(q, values[values.length - 1]))
          }
        } else for (let i = 0; i < times.length; i++) values.push([track.values[i * 3]!, track.values[i * 3 + 1]!, track.values[i * 3 + 2]!])
        const [nodeName, fbxProp] = prop === 'position' ? ['T', 'Lcl Translation'] : prop === 'quaternion' ? ['R', 'Lcl Rotation'] : prop === 'scale' ? ['S', 'Lcl Scaling'] : ['', '']
        if (!nodeName) continue
        const cn = id()
        const first = values[0] ?? [0, 0, 0]
        this.objects.push(
          [
            `\tAnimationCurveNode: ${cn}, "AnimCurveNode::${nodeName}", "" {`,
            '\t\tProperties70:  {',
            `\t\t\tP: "d|X", "Number", "", "A",${num(first[0])}`,
            `\t\t\tP: "d|Y", "Number", "", "A",${num(first[1])}`,
            `\t\t\tP: "d|Z", "Number", "", "A",${num(first[2])}`,
            '\t\t}',
            '\t}',
          ].join('\n'),
        )
        this.count('AnimationCurveNode')
        this.connect(cn, layer)
        this.connect(cn, model, fbxProp)
        const keyTimes = times.map((t) => String(Math.round(t * KTIME)))
        ;(['X', 'Y', 'Z'] as const).forEach((axis, k) => {
          const curve = id()
          this.objects.push(
            [
              `\tAnimationCurve: ${curve}, "AnimCurve::", "" {`,
              '\t\tDefault: 0',
              '\t\tKeyVer: 4009',
              array('\t\t', 'KeyTime', keyTimes),
              array('\t\t', 'KeyValueFloat', values.map((v) => v[k]!)),
              // One linear segment flag shared by every key.
              array('\t\t', 'KeyAttrFlags', [260]),
              array('\t\t', 'KeyAttrDataFloat', [0, 0, 218434821, 0]),
              array('\t\t', 'KeyAttrRefCount', [times.length]),
              '\t}',
            ].join('\n'),
          )
          this.count('AnimationCurve')
          this.connect(curve, cn, `d|${axis}`)
        })
      }
    }
  }
}

/** FBX ASCII text for the children of `root` (root itself is the FBX scene root). */
export function writeFbx(root: THREE.Object3D, clips: readonly THREE.AnimationClip[] = []): string {
  nextId = 0
  const w = new Writer()
  root.updateMatrixWorld(true)
  for (const c of root.children) w.model(c, 0)
  w.skinning()
  if (clips.length) w.animation(root, clips)
  const types = [['GlobalSettings', 1] as const, ...[...w.counts.entries()]]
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
    '\t\tP: "TimeMode", "enum", "", "",0',
    '\t}',
    '}',
    'Definitions:  {',
    '\tVersion: 100',
    `\tCount: ${types.reduce((n, [, c]) => n + c, 0)}`,
    ...types.map(([t, c]) => `\tObjectType: "${t}" {\n\t\tCount: ${c}\n\t}`),
    '}',
    'Objects:  {',
    ...w.objects,
    '}',
    'Connections:  {',
    ...w.connections,
    '}',
    '',
  ].join('\n')
}
