import { z } from 'zod'
import {
  aiPromptOf, aiReferenceOf, addGroup, addLight, addPrimitive, replaceNodeMesh, applyModifiers, deleteNodes, duplicateNodes, importContent, renameNode, setModifiers, setTransform,
  setTransforms, setVisibility, updateMaterial,
} from '@/core/commands/scene-commands'
import { coreEvents } from '@/core/events/emitter'
import { createMaterial, createMeshNode, newId } from '@/core/project/factory'
import type { BoneNode, Scene, SceneNode, Transform, Vec3 } from '@/core/project/types'
import { worldMatrix } from '@/core/project/world'
import { resetPose } from '@/core/commands/rig-commands'
import { computeBounds, computeNormals, type MeshData } from '@/geometry/mesh/mesh-data'
import type { Modifier } from '@/geometry/modifiers'
import { edgeFaces, faceNormal, fromMeshData, toMeshData, type EditMesh } from '@/geometry/edit/edit-mesh'
import { bevelEdges, deleteFaces, extrudeFaces, insetFaces } from '@/geometry/edit/edit-ops'
import type { PrimitiveKind } from '@/geometry/primitives'
import i18n from '@/i18n'
import { runBoolean } from '@/lib/jobs/boolean-jobs'
import { analyzeSelection, decimateSelection, repairSelection, runMeshTask, subdivideSelection, voxelRemeshSelection } from '@/lib/jobs/mesh-jobs'
import { renderRequest, renderWithViewport } from '@/lib/render/render'
import { runPrintChecks } from '@/lib/print/print-3d'
import { applyMotion } from '@/lib/animation/motion'
import { quadRemeshMeshes } from '@/lib/retopo/quad-remesh'
import { MOTIONS } from '@/geometry/rig/motions'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { normalizeViews, REVIEW_VIEWS } from '@/core/ai/art-director'
import { primaryMesh } from '@/core/project/scene-ops'
import { generateForAgent, activeStyle } from '@/lib/ai/generate'
import { textureNode } from '@/lib/ai/texture'
import { tryExclusiveAiTask, type AiRefusal } from '@/lib/ai/busy'
import { useAiStore } from '@/stores/ai-store'
import { useOptionsStore } from '@/stores/options-store'

/**
 * Scene tools for AI agents (Claude Code, Copilot CLI… through the ForMax MCP server,
 * and any future in-app agent). Every mutation goes through a document command, so it is
 * undoable and, during an agent session, grouped into a single undo step.
 *
 * Conventions given to agents: Y is up, units are metres, rotations are degrees.
 */
export type ToolContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
export interface ToolResult {
  content: ToolContent[]
  isError?: boolean
}

export interface SceneTool {
  name: string
  description: string
  /** JSON Schema of the arguments (sent to agents as-is). */
  inputSchema: Record<string, unknown>
  run: (args: unknown) => Promise<ToolResult>
}

const MAX_VERTICES = 100_000
const MAX_FACES = 200_000
const deg = (v: number) => (v * Math.PI) / 180
const toDeg = (v: number) => Math.round(((v * 180) / Math.PI) * 1000) / 1000
const round = (v: number) => Math.round(v * 10000) / 10000
const doc = () => useDocumentStore.getState()
const triangleCountOf = (id: string): number | null => {
  const scene = getScene()
  const node = scene.nodes[id]
  return node?.kind === 'mesh' ? (scene.meshes[node.meshId]?.indices.length ?? 0) / 3 : null
}

const text = (value: unknown): ToolResult => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }] })
const fail = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true })

const vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])
const vec3Schema = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 }
const idsSchema = { type: 'array', items: { type: 'string' }, minItems: 1 }
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'hex colour like #aabbcc')

function node(scene: Scene, id: string): SceneNode {
  const n = scene.nodes[id]
  if (!n) throw new ToolError(`No object with id "${id}". Call get_scene to list ids.`)
  return n
}
class ToolError extends Error {}

/** Compact description of one object for the agent. */
function describe(scene: Scene, n: SceneNode) {
  const t = n.transform
  const base = {
    id: n.id,
    name: n.name,
    kind: n.kind,
    parentId: n.parentId,
    position: t.position.map(round),
    rotation_deg: t.rotation.map(toDeg),
    scale: t.scale.map(round),
    visible: n.visible,
  }
  if (n.kind === 'mesh') {
    const mesh = scene.meshes[n.meshId]
    const mat = scene.materials[n.materialId]
    const b = mesh ? computeBounds(mesh) : null
    return {
      ...base,
      triangles: mesh ? mesh.indices.length / 3 : 0,
      vertices: mesh ? mesh.positions.length / 3 : 0,
      hasUvs: !!mesh?.uvs,
      // Local bounds scaled and moved (rotation ignored) — good enough to place things.
      approxWorldBounds: b && {
        min: b.min.map((v, a) => round(v * t.scale[a]! + t.position[a]!)),
        max: b.max.map((v, a) => round(v * t.scale[a]! + t.position[a]!)),
      },
      material: mat && { color: mat.baseColor, metallic: mat.metallic, roughness: mat.roughness, textured: Object.keys(mat.maps).length > 0 },
      modifiers: n.modifiers?.map((m) => ({ type: m.type, enabled: m.enabled, ...(m.type === 'mirror' ? { axis: m.axis } : { levels: m.levels }) })) ?? [],
    }
  }
  if (n.kind === 'points') return { ...base, points: (scene.pointClouds[n.pointsId]?.positions.length ?? 0) / 3 }
  return { ...base, children: n.children }
}

/** The armature node of `id`, or of the armature a bone id belongs to. */
function armatureOf(scene: Scene, id: string): SceneNode {
  let n: SceneNode | undefined = node(scene, id)
  while (n && n.kind === 'bone') n = n.parentId ? scene.nodes[n.parentId] : undefined
  if (!n || n.kind !== 'armature') throw new ToolError(`"${scene.nodes[id]!.name}" is not an armature or a bone. Call get_scene to find armature ids.`)
  return n
}

/** Bones of an armature, parents before children. */
function bonesOf(scene: Scene, armatureId: string): BoneNode[] {
  const out: BoneNode[] = []
  const walk = (id: string) => {
    for (const c of scene.nodes[id]?.children ?? []) {
      const n = scene.nodes[c]
      if (n?.kind !== 'bone') continue
      out.push(n)
      walk(c)
    }
  }
  walk(armatureId)
  return out
}

/** One bone for the agent: local pose, rest pose and where it sits in the world (head → tail along local +Y). */
function describeBone(scene: Scene, b: BoneNode) {
  const m = worldMatrix(scene, b.id)
  const head = [m[12]!, m[13]!, m[14]!]
  const tail = [m[4]! * b.length + m[12]!, m[5]! * b.length + m[13]!, m[6]! * b.length + m[14]!]
  const parent = b.parentId ? scene.nodes[b.parentId] : undefined
  return {
    id: b.id,
    name: b.name,
    parentBoneId: parent?.kind === 'bone' ? parent.id : null,
    length: round(b.length),
    position: b.transform.position.map(round),
    rotation_deg: b.transform.rotation.map(toDeg),
    ...(b.rest ? { rest_position: b.rest.position.map(round), rest_rotation_deg: b.rest.rotation.map(toDeg) } : {}),
    world_head: head.map(round),
    world_tail: tail.map(round),
  }
}

function selectIds(ids: readonly string[]) {
  const scene = getScene()
  const valid = ids.filter((id) => scene.nodes[id])
  useDocumentStore.setState({ selection: { ids: valid, activeId: valid[valid.length - 1] ?? null } })
}

/** Defines a tool whose arguments are validated with Zod. */
function tool<S extends z.ZodTypeAny>(name: string, description: string, schema: S, inputSchema: Record<string, unknown>, run: (args: z.infer<S>) => Promise<ToolResult> | ToolResult): SceneTool {
  return {
    name,
    description,
    inputSchema: { type: 'object', additionalProperties: false, ...inputSchema },
    run: async (raw) => {
      const parsed = schema.safeParse(raw ?? {})
      if (!parsed.success) return fail(`Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'args'}: ${i.message}`).join('; ')}`)
      try {
        return await run(parsed.data)
      } catch (err) {
        return fail(err instanceof ToolError ? err.message : `Error: ${(err as Error).message}`)
      }
    },
  }
}

const base64 = (bytes: Uint8Array): string => {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
const refusal = (r: AiRefusal) => i18n.t(r.key, { ...r.params, lng: 'en' })
const busyText = (busy: string) => `Another AI task (${busy}) is running in ForMax. Wait for it to finish and try again.`

const PRIMITIVES = ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'plane'] as const

export const SCENE_TOOLS: SceneTool[] = [
  tool('get_scene', 'Lists every object of the open ForMax scene (ids, names, transforms, approximate bounds, materials, modifiers) and the current selection. Call it first. Y is up, metres, degrees.', z.object({}), { properties: {} }, () => {
    const scene = getScene()
    const sel = doc().selection
    return text({ conventions: 'Y up, metres, rotations in degrees', selection: sel.ids, active: sel.activeId, objects: Object.values(scene.nodes).map((n) => describe(scene, n)) })
  }),

  tool(
    'add_primitive',
    'Adds a primitive mesh (1 m size, resting on the grid unless position is given). Returns the new object id.',
    z.object({ kind: z.enum(PRIMITIVES), name: z.string().max(80).optional(), position: vec3.optional(), rotation_deg: vec3.optional(), scale: vec3.optional(), color: color.optional() }),
    {
      properties: { kind: { type: 'string', enum: PRIMITIVES }, name: { type: 'string' }, position: vec3Schema, rotation_deg: vec3Schema, scale: vec3Schema, color: { type: 'string', description: '#rrggbb' } },
      required: ['kind'],
    },
    (a) => {
      const label = a.name ?? i18n.t(`tools.${a.kind}`)
      const cmd = addPrimitive(a.kind as PrimitiveKind, label, [0, 0, 0])
      doc().execute(cmd)
      const id = cmd.selectAfter?.[0]
      if (!id) throw new ToolError('Could not add the primitive')
      const n = getScene().nodes[id]!
      const position = a.position ?? n.transform.position
      doc().execute(setTransform(id, { position: position as Vec3, ...(a.rotation_deg ? { rotation: a.rotation_deg.map(deg) as Vec3 } : {}), ...(a.scale ? { scale: a.scale as Vec3 } : {}) }))
      if (a.color && n.kind === 'mesh') doc().execute(updateMaterial(n.materialId, { baseColor: a.color }))
      return text({ id, name: label })
    },
  ),

  tool(
    'set_transform',
    'Sets absolute position (m), rotation (degrees, XYZ Euler) and/or scale of an object. Omitted fields keep their value.',
    z.object({ id: z.string(), position: vec3.optional(), rotation_deg: vec3.optional(), scale: vec3.optional() }),
    { properties: { id: { type: 'string' }, position: vec3Schema, rotation_deg: vec3Schema, scale: vec3Schema }, required: ['id'] },
    (a) => {
      node(getScene(), a.id)
      doc().execute(setTransform(a.id, { ...(a.position ? { position: a.position as Vec3 } : {}), ...(a.rotation_deg ? { rotation: a.rotation_deg.map(deg) as Vec3 } : {}), ...(a.scale ? { scale: a.scale as Vec3 } : {}) }))
      return text(describe(getScene(), getScene().nodes[a.id]!))
    },
  ),

  tool(
    'set_material',
    "Changes the PBR material of a mesh object: base colour (#rrggbb), metallic and roughness (0..1), emissive colour and intensity. Duplicated objects may share a material.",
    z.object({ id: z.string(), color: color.optional(), metallic: z.number().min(0).max(1).optional(), roughness: z.number().min(0).max(1).optional(), emissive: color.optional(), emissive_intensity: z.number().min(0).max(100).optional() }),
    {
      properties: { id: { type: 'string' }, color: { type: 'string' }, metallic: { type: 'number' }, roughness: { type: 'number' }, emissive: { type: 'string' }, emissive_intensity: { type: 'number' } },
      required: ['id'],
    },
    (a) => {
      const n = node(getScene(), a.id)
      if (n.kind !== 'mesh') throw new ToolError(`"${n.name}" is not a mesh`)
      doc().execute(
        updateMaterial(n.materialId, {
          ...(a.color ? { baseColor: a.color } : {}),
          ...(a.metallic !== undefined ? { metallic: a.metallic } : {}),
          ...(a.roughness !== undefined ? { roughness: a.roughness } : {}),
          ...(a.emissive ? { emissive: a.emissive } : {}),
          ...(a.emissive_intensity !== undefined ? { emissiveIntensity: a.emissive_intensity } : {}),
        }),
      )
      return text('ok')
    },
  ),

  tool('rename_object', 'Renames an object.', z.object({ id: z.string(), name: z.string().min(1).max(80) }), { properties: { id: { type: 'string' }, name: { type: 'string' } }, required: ['id', 'name'] }, (a) => {
    node(getScene(), a.id)
    doc().execute(renameNode(a.id, a.name))
    return text('ok')
  }),

  tool('delete_objects', 'Deletes objects (and their children).', z.object({ ids: z.array(z.string()).min(1) }), { properties: { ids: idsSchema }, required: ['ids'] }, (a) => {
    a.ids.forEach((id) => node(getScene(), id))
    doc().execute(deleteNodes(a.ids))
    return text('ok')
  }),

  tool('duplicate_objects', 'Duplicates objects. Returns the ids of the copies (they share geometry until edited).', z.object({ ids: z.array(z.string()).min(1) }), { properties: { ids: idsSchema }, required: ['ids'] }, (a) => {
    a.ids.forEach((id) => node(getScene(), id))
    const cmd = duplicateNodes(getScene(), a.ids)
    doc().execute(cmd)
    return text({ ids: cmd.selectAfter ?? [] })
  }),

  tool('group_objects', 'Puts objects inside a new group (empty parent). Returns the group id.', z.object({ name: z.string().min(1).max(80), ids: z.array(z.string()).min(1) }), { properties: { name: { type: 'string' }, ids: idsSchema }, required: ['name', 'ids'] }, (a) => {
    a.ids.forEach((id) => node(getScene(), id))
    const cmd = addGroup(a.name, a.ids)
    doc().execute(cmd)
    return text({ id: cmd.selectAfter?.[0] })
  }),

  tool('set_visibility', 'Shows or hides objects.', z.object({ ids: z.array(z.string()).min(1), visible: z.boolean() }), { properties: { ids: idsSchema, visible: { type: 'boolean' } }, required: ['ids', 'visible'] }, (a) => {
    doc().execute(setVisibility(a.ids, a.visible))
    return text('ok')
  }),

  tool(
    'add_modifier',
    'Adds a non-destructive modifier to a mesh: "mirror" (axis x|y|z, mirrors across the object origin) or "subdivision" (levels 1-3, smooths and densifies).',
    z.object({ id: z.string(), type: z.enum(['mirror', 'subdivision']), axis: z.enum(['x', 'y', 'z']).optional(), levels: z.number().int().min(1).max(3).optional() }),
    { properties: { id: { type: 'string' }, type: { type: 'string', enum: ['mirror', 'subdivision'] }, axis: { type: 'string', enum: ['x', 'y', 'z'] }, levels: { type: 'integer' } }, required: ['id', 'type'] },
    (a) => {
      const n = node(getScene(), a.id)
      if (n.kind !== 'mesh') throw new ToolError(`"${n.name}" is not a mesh`)
      const mod: Modifier = a.type === 'mirror' ? { id: newId('mod'), type: 'mirror', enabled: true, axis: a.axis ?? 'x' } : { id: newId('mod'), type: 'subdivision', enabled: true, levels: a.levels ?? 1 }
      doc().execute(setModifiers(a.id, [...(n.modifiers ?? []), mod]))
      return text('ok')
    },
  ),

  tool('apply_modifiers', "Bakes a mesh's modifiers into its geometry.", z.object({ id: z.string() }), { properties: { id: { type: 'string' } }, required: ['id'] }, (a) => {
    node(getScene(), a.id)
    doc().execute(applyModifiers(a.id))
    return text('ok')
  }),

  tool(
    'boolean',
    'Boolean operation: combines target_id with tool_ids ("union", "difference" = cut the tools out of the target, "intersect"). The target mesh is replaced; tool objects are kept (delete or hide them afterwards if needed).',
    z.object({ target_id: z.string(), tool_ids: z.array(z.string()).min(1), operation: z.enum(['union', 'difference', 'intersect']) }),
    { properties: { target_id: { type: 'string' }, tool_ids: idsSchema, operation: { type: 'string', enum: ['union', 'difference', 'intersect'] } }, required: ['target_id', 'tool_ids', 'operation'] },
    async (a) => {
      ;[a.target_id, ...a.tool_ids].forEach((id) => node(getScene(), id))
      selectIds([...a.tool_ids, a.target_id]) // active (last) = target
      await runBoolean(a.operation)
      return text(describe(getScene(), getScene().nodes[a.target_id]!))
    },
  ),

  tool(
    'create_mesh',
    `Creates a new mesh object from your own geometry: vertices [[x,y,z],…] in metres (object space) and faces as lists of vertex indices (polygons, counter-clockwise seen from outside). Up to ${MAX_VERTICES} vertices.`,
    z.object({
      name: z.string().min(1).max(80),
      vertices: z.array(vec3).min(3).max(MAX_VERTICES),
      faces: z.array(z.array(z.number().int().min(0)).min(3)).min(1).max(MAX_FACES),
      position: vec3.optional(),
      color: color.optional(),
    }),
    {
      properties: {
        name: { type: 'string' },
        vertices: { type: 'array', items: vec3Schema },
        faces: { type: 'array', items: { type: 'array', items: { type: 'integer' }, minItems: 3 } },
        position: vec3Schema,
        color: { type: 'string' },
      },
      required: ['name', 'vertices', 'faces'],
    },
    (a) => {
      const n = a.vertices.length
      const tris: number[] = []
      for (const f of a.faces) {
        if (f.some((i) => i >= n)) throw new ToolError(`Face uses vertex index out of range (0..${n - 1})`)
        for (let k = 1; k + 1 < f.length; k++) tris.push(f[0]!, f[k]!, f[k + 1]!) // fan triangulation
      }
      const mesh: MeshData = { positions: Float32Array.from(a.vertices.flat()), indices: Uint32Array.from(tris) }
      mesh.normals = computeNormals(mesh)
      const meshId = newId('mesh')
      const material = createMaterial({ name: `${a.name} material`, ...(a.color ? { baseColor: a.color } : {}) })
      const created = createMeshNode(a.name, meshId, material.id, { position: (a.position ?? [0, 0, 0]) as Vec3 })
      doc().execute(importContent({ nodes: [created], meshes: { [meshId]: mesh }, materials: [material], rootIds: [created.id] }, a.name))
      return text({ id: created.id, triangles: tris.length / 3 })
    },
  ),

  tool('shade', 'Sets smooth or flat shading on meshes (recomputes normals).', z.object({ ids: z.array(z.string()).min(1), mode: z.enum(['smooth', 'flat']) }), { properties: { ids: idsSchema, mode: { type: 'string', enum: ['smooth', 'flat'] } }, required: ['ids', 'mode'] }, async (a) => {
    selectIds(a.ids)
    await runMeshTask(a.mode === 'smooth' ? 'mesh.smoothNormals' : 'mesh.flatNormals', a.mode === 'smooth' ? 'jobs.tasks.smoothNormals' : 'jobs.tasks.flatNormals')
    return text('ok')
  }),

  tool('uv_unwrap', 'Automatic UV unwrap of meshes (needed before texturing).', z.object({ ids: z.array(z.string()).min(1) }), { properties: { ids: idsSchema }, required: ['ids'] }, async (a) => {
    selectIds(a.ids)
    const v = useOptionsStore.getState().values
    await runMeshTask('uv.smartUnwrap', 'jobs.tasks.smartUnwrap', { options: { margin: Number(v['uv-textures.islandMargin'] ?? 0.01), rotate: true, angleLimit: 66 } })
    return text('ok')
  }),

  tool(
    'decimate',
    'Reduces the triangle count of meshes, keeping their shape and UVs. Give either target_triangles or keep_ratio (0..1).',
    z.object({ ids: z.array(z.string()).min(1), target_triangles: z.number().int().min(4).optional(), keep_ratio: z.number().gt(0).max(1).optional() }),
    {
      properties: { ids: idsSchema, target_triangles: { type: 'integer', minimum: 4 }, keep_ratio: { type: 'number', exclusiveMinimum: 0, maximum: 1 } },
      required: ['ids'],
    },
    async (a) => {
      const before = a.ids.map((id) => triangleCountOf(id))
      await decimateSelection({ targetTriangles: a.target_triangles, ratio: a.target_triangles ? undefined : (a.keep_ratio ?? 0.5), preserveUv: true, lockBorder: false }, a.ids)
      return text(JSON.stringify(a.ids.map((id, i) => ({ id, before: before[i], after: triangleCountOf(id) }))))
    },
  ),

  tool(
    'analyze_mesh',
    'Checks mesh quality: holes, open/non-manifold edges, flipped faces, degenerate triangles, loose pieces, watertightness, size and volume.',
    z.object({ ids: z.array(z.string()).min(1) }),
    { properties: { ids: idsSchema }, required: ['ids'] },
    async (a) => text(JSON.stringify(await analyzeSelection(a.ids))),
  ),

  tool(
    'repair_mesh',
    'Repairs meshes: removes degenerate triangles and small loose pieces, makes faces point outwards consistently and closes small holes.',
    z.object({ ids: z.array(z.string()).min(1), max_hole_edges: z.number().int().min(3).max(10000).optional() }),
    { properties: { ids: idsSchema, max_hole_edges: { type: 'integer', minimum: 3 } }, required: ['ids'] },
    async (a) => {
      await repairSelection({ maxHoleEdges: a.max_hole_edges }, a.ids)
      return text(JSON.stringify(await analyzeSelection(a.ids)))
    },
  ),

  tool(
    'print_check',
    'Checks meshes for 3D printing as placed in the scene (metres, Y up): watertightness plus overhang area needing supports and thin walls, using the Print 3D options (minimum thickness in mm, overhang angle).',
    z.object({ ids: z.array(z.string()).min(1) }),
    { properties: { ids: idsSchema }, required: ['ids'] },
    async (a) => text(JSON.stringify(await runPrintChecks(a.ids))),
  ),

  tool(
    'voxel_remesh',
    'Rebuilds meshes on a voxel grid: uniform triangles, overlapping pieces merged, self-intersections removed. voxel_size is the detail size in metres (smaller = finer, slower). UVs are lost. Repair the mesh first if it has holes.',
    z.object({ ids: z.array(z.string()).min(1), voxel_size: z.number().positive() }),
    { properties: { ids: idsSchema, voxel_size: { type: 'number', exclusiveMinimum: 0 } }, required: ['ids', 'voxel_size'] },
    async (a) => {
      await voxelRemeshSelection(a.voxel_size, { nodeIds: a.ids })
      return text(JSON.stringify(a.ids.map((id) => ({ id, triangles: triangleCountOf(id) }))))
    },
  ),

  tool(
    'edit_mesh',
    "Edits a mesh's faces or edges in its own (object) space. Faces are chosen by the direction they face: those within angle_deg (default 30) of direction (e.g. [0,1,0] = facing up); no direction = every face. extrude pushes them out by amount (metres, negative = inwards); inset shrinks each face inside itself by amount (0–1); delete removes them (opens holes); bevel rounds the sharp edges (faces meeting at more than angle_deg) of the chosen faces with width amount (metres) and segments rows (1 = flat chamfer, more = rounder). Quads stay quads. One undo step.",
    z.object({
      id: z.string(),
      operation: z.enum(['extrude', 'inset', 'delete', 'bevel']),
      direction: vec3.optional(),
      angle_deg: z.number().min(0).max(180).optional(),
      amount: z.number().finite().optional(),
      segments: z.number().int().min(1).max(32).optional(),
    }),
    {
      properties: {
        id: { type: 'string' },
        operation: { type: 'string', enum: ['extrude', 'inset', 'delete', 'bevel'] },
        direction: { ...vec3Schema, description: 'faces facing this way (object space); omit for all faces' },
        angle_deg: { type: 'number', minimum: 0, maximum: 180 },
        amount: { type: 'number', description: 'extrude: distance; inset: 0–1; bevel: width' },
        segments: { type: 'integer', minimum: 1, maximum: 32, description: 'bevel only: rows across each edge' },
      },
      required: ['id', 'operation'],
    },
    (a) => {
      const scene = getScene()
      const n = node(scene, a.id)
      if (n.kind !== 'mesh') throw new ToolError(`${a.id} is not a mesh`)
      const data = scene.meshes[n.meshId]
      if (!data) throw new ToolError(`${a.id} has no geometry`)
      const e = fromMeshData(data)
      const cos = Math.cos(((a.angle_deg ?? 30) * Math.PI) / 180)
      const dir = a.direction ? (() => {
        const l = Math.hypot(...a.direction!) || 1
        return a.direction!.map((v) => v / l) as Vec3
      })() : null
      const chosen = e.faces.map((_, f) => f).filter((f) => {
        if (!dir) return true
        const fn = faceNormal(e, f)
        return fn[0] * dir[0] + fn[1] * dir[1] + fn[2] * dir[2] >= cos
      })
      if (!chosen.length) throw new ToolError('No face faces that direction: widen angle_deg or change direction')
      let next: EditMesh
      let labelKey: string
      switch (a.operation) {
        case 'extrude':
          next = extrudeFaces(e, chosen, a.amount ?? 0.25).mesh
          labelKey = 'history.extrude'
          break
        case 'inset':
          next = insetFaces(e, chosen, Math.min(0.95, Math.max(0.01, a.amount ?? 0.2))).mesh
          labelKey = 'history.inset'
          break
        case 'delete':
          next = deleteFaces(e, chosen)
          labelKey = 'history.deleteElements'
          break
        case 'bevel': {
          // Sharp edges (dihedral angle above angle_deg) touching the chosen faces.
          const set = new Set(chosen)
          const keys: string[] = []
          for (const [key, faces] of edgeFaces(e)) {
            if (faces.length !== 2 || !faces.some((f) => set.has(f))) continue
            const n1 = faceNormal(e, faces[0]!), n2 = faceNormal(e, faces[1]!)
            if (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2] < cos) keys.push(key)
          }
          if (!keys.length) throw new ToolError('No sharp edges there: lower angle_deg')
          next = bevelEdges(e, keys, Math.max(1e-4, a.amount ?? 0.05), a.segments ?? 1).mesh
          labelKey = 'history.bevel'
          break
        }
      }
      useDocumentStore.getState().execute(replaceNodeMesh(a.id, toMeshData(next).mesh, labelKey))
      return text(JSON.stringify({ id: a.id, faces_changed: chosen.length, triangles: triangleCountOf(a.id) }))
    },
  ),

  tool(
    'subdivide',
    'Smooths and densifies meshes with Loop subdivision: each level multiplies the triangles by 4. Refused for a mesh that would pass 2,000,000 triangles.',
    z.object({ ids: z.array(z.string()).min(1), levels: z.number().int().min(1).max(3).optional() }),
    { properties: { ids: idsSchema, levels: { type: 'integer', minimum: 1, maximum: 3, description: 'default 1' } }, required: ['ids'] },
    async (a) => {
      for (let i = 0; i < (a.levels ?? 1); i++) await subdivideSelection({ nodeIds: a.ids })
      return text(JSON.stringify(a.ids.map((id) => ({ id, triangles: triangleCountOf(id) }))))
    },
  ),

  tool(
    'add_light',
    'Adds a light. directional = sun (parallel rays, position only gives its direction towards the origin), point = bulb, spot = cone aimed at the origin. Intensity defaults suit each type. Returns its id.',
    z.object({ type: z.enum(['directional', 'point', 'spot']), position: vec3.optional(), intensity: z.number().min(0).max(1000).optional(), name: z.string().min(1).max(80).optional() }),
    {
      properties: { type: { type: 'string', enum: ['directional', 'point', 'spot'] }, position: vec3Schema, intensity: { type: 'number', minimum: 0 }, name: { type: 'string' } },
      required: ['type'],
    },
    (a) => {
      const cmd = addLight(a.type, a.name ?? i18n.t(`render.lights.${a.type}`), a.position as Vec3 | undefined, a.intensity)
      useDocumentStore.getState().execute(cmd)
      return text(JSON.stringify({ id: cmd.selectAfter![0] }))
    },
  ),

  tool(
    'render_image',
    "Renders the final image (from the selected or first scene camera, else the viewport's view) with the Render settings and returns it as PNG. engine 'pathtracing' gives physically based light (soft shadows, bounces) but is slower; samples is per pixel. Use it to judge materials and lighting; capture_viewport is faster for checking shapes.",
    z.object({ width: z.number().int().min(64).max(1920).optional(), height: z.number().int().min(64).max(1920).optional(), engine: z.enum(['raster', 'pathtracing']).optional(), samples: z.number().int().min(1).max(512).optional() }),
    {
      properties: {
        width: { type: 'integer', minimum: 64, maximum: 1920, description: 'default 960' },
        height: { type: 'integer', minimum: 64, maximum: 1920, description: 'default 540' },
        engine: { type: 'string', enum: ['raster', 'pathtracing'] },
        samples: { type: 'integer', minimum: 1, maximum: 512 },
      },
    },
    async (a) => {
      const base = renderRequest()
      const request = { ...base, width: a.width ?? 960, height: a.height ?? 540, ...(a.engine ? { engine: a.engine } : {}), ...(a.samples ? { samples: a.samples } : {}) }
      const blob = await renderWithViewport(request)
      if (!blob) throw new ToolError('The viewport is not available')
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return { content: [{ type: 'image', data: btoa(binary), mimeType: 'image/png' }] }
    },
  ),

  tool(
    'quad_remesh',
    'Rebuilds meshes as quads with Instant Meshes, adding "<name> quads" next to each original (which stays). faces is the target face count; symmetry_x remeshes the x ≥ 0 half and mirrors it (closed meshes only). Fails if the user has not installed the tool yet (they must run Retopology > Quad remesh once).',
    z.object({ ids: z.array(z.string()).min(1), faces: z.number().int().min(16).max(2_000_000), pure_quads: z.boolean().optional(), symmetry_x: z.boolean().optional() }),
    { properties: { ids: idsSchema, faces: { type: 'integer', minimum: 16 }, pure_quads: { type: 'boolean' }, symmetry_x: { type: 'boolean' } }, required: ['ids', 'faces'] },
    async (a) => {
      const r = await quadRemeshMeshes({ nodeIds: a.ids, faces: a.faces, ...(a.pure_quads !== undefined ? { pureQuads: a.pure_quads } : {}), ...(a.symmetry_x !== undefined ? { symmetryX: a.symmetry_x } : {}), interactive: false })
      if ('error' in r) return fail(i18n.t(r.error, { lng: 'en' }))
      return text(JSON.stringify(r.map((x) => ({ source: x.sourceId, id: x.newId, faces: x.faces, quad_percent: x.quadPercent }))))
    },
  ),

  tool(
    'animate_armature',
    `Writes a procedural body motion on a humanoid armature's bones from the timeline start (one undo step). motion: ${MOTIONS.join(', ')}. speed and amount default to 1.`,
    z.object({ id: z.string(), motion: z.enum(MOTIONS), seconds: z.number().min(0.5).max(30), speed: z.number().min(0.1).max(4).optional(), amount: z.number().min(0).max(3).optional() }),
    {
      properties: { id: { type: 'string', description: 'armature id' }, motion: { type: 'string', enum: [...MOTIONS] }, seconds: { type: 'number', minimum: 0.5, maximum: 30 }, speed: { type: 'number' }, amount: { type: 'number' } },
      required: ['id', 'motion', 'seconds'],
    },
    (a) => {
      const r = applyMotion(a.id, { kind: a.motion, seconds: a.seconds, ...(a.speed !== undefined ? { speed: a.speed } : {}), ...(a.amount !== undefined ? { amount: a.amount } : {}) })
      return 'error' in r ? fail(i18n.t(r.error, { lng: 'en' })) : text(JSON.stringify({ frames: r.frames }))
    },
  ),

  tool(
    'get_armature',
    'Reads a skeleton: every bone (parents first) with its id, name, parent bone, length, local position (m) and rotation (degrees, XYZ Euler, relative to its parent), rest pose when the skeleton is bound, and world head/tail positions (a bone points along its local +Y). Also lists the meshes skinned to it. Accepts an armature id or the id of one of its bones.',
    z.object({ id: z.string() }),
    { properties: { id: { type: 'string', description: 'armature id (or one of its bones)' } }, required: ['id'] },
    (a) => {
      const scene = getScene()
      const armature = armatureOf(scene, a.id)
      const skinned = Object.values(scene.nodes).filter((n) => n.kind === 'mesh' && n.skinId && scene.skins?.[n.skinId]?.armatureId === armature.id)
      return text({ id: armature.id, name: armature.name, bones: bonesOf(scene, armature.id).map((b) => describeBone(scene, b)), skinnedMeshes: skinned.map((n) => ({ id: n.id, name: n.name })) })
    },
  ),

  tool(
    'pose_bones',
    'Poses bones of one skeleton in a single undo step. Each entry sets the local rotation (degrees, XYZ Euler) and/or local position (m) of a bone; with relative: true the values are added to the current pose instead of replacing it. Omitted fields keep their value. Skinned meshes follow. Returns the posed bones with their new world head/tail. To key the pose, the user sets keyframes from the Animation workspace.',
    z.object({
      bones: z.array(z.object({ id: z.string(), rotation_deg: vec3.optional(), position: vec3.optional() })).min(1).max(500),
      relative: z.boolean().optional(),
    }),
    {
      properties: {
        bones: { type: 'array', minItems: 1, items: { type: 'object', additionalProperties: false, properties: { id: { type: 'string', description: 'bone id' }, rotation_deg: vec3Schema, position: vec3Schema }, required: ['id'] } },
        relative: { type: 'boolean' },
      },
      required: ['bones'],
    },
    (a) => {
      const scene = getScene()
      let armatureId: string | null = null
      const items = a.bones.map((b) => {
        const n = node(scene, b.id)
        if (n.kind !== 'bone') throw new ToolError(`"${n.name}" is not a bone. Call get_armature to list bone ids.`)
        if (!b.rotation_deg && !b.position) throw new ToolError(`Bone "${n.name}": give rotation_deg and/or position`)
        const owner = armatureOf(scene, n.id).id
        if (armatureId && owner !== armatureId) throw new ToolError('All bones must belong to the same armature')
        armatureId = owner
        const t = n.transform
        const transform: Partial<Transform> = {}
        if (b.rotation_deg) transform.rotation = b.rotation_deg.map((v, i) => deg(v) + (a.relative ? t.rotation[i]! : 0)) as Vec3
        if (b.position) transform.position = b.position.map((v, i) => v + (a.relative ? t.position[i]! : 0)) as Vec3
        return { id: n.id, transform }
      })
      doc().execute(setTransforms(items))
      const after = getScene()
      return text(items.map(({ id }) => describeBone(after, after.nodes[id] as BoneNode)))
    },
  ),

  tool(
    'reset_pose',
    'Puts every bone of a skeleton back on its rest (bind) pose. Only bones of a skeleton bound to a mesh have a rest pose; others stay as they are.',
    z.object({ id: z.string() }),
    { properties: { id: { type: 'string', description: 'armature id (or one of its bones)' } }, required: ['id'] },
    (a) => {
      const armature = armatureOf(getScene(), a.id)
      doc().execute(resetPose(armature.id))
      return text('ok')
    },
  ),

  tool('select', 'Selects objects in the editor (the user sees the selection).', z.object({ ids: z.array(z.string()) }), { properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] }, (a) => {
    selectIds(a.ids)
    return text('ok')
  }),

  tool(
    'get_ai_info',
    'What an AI-generated object was made from: its description (prompt), the project style and, when it has one, the reference image it was generated or textured from (returned as an image). Use it before judging or correcting a generated model.',
    z.object({ id: z.string() }),
    { properties: { id: { type: 'string' } }, required: ['id'] },
    (a) => {
      const scene = getScene()
      node(scene, a.id)
      const mesh = primaryMesh(scene, a.id)
      const prompt = aiPromptOf(scene, a.id) ?? (mesh ? aiPromptOf(scene, mesh) : null)
      const ref = aiReferenceOf(scene, a.id) ?? (mesh ? aiReferenceOf(scene, mesh) : null)
      const style = activeStyle()
      const info = { id: a.id, main_mesh: mesh, prompt, style: style ? { name: style.name, prompt: style.prompt, negative: style.negative, ...(style.guide?.trim() ? { guide: style.guide.slice(0, 8000) } : {}) } : null, has_reference: !!ref }
      const content: ToolResult['content'] = [{ type: 'text', text: JSON.stringify(info) }]
      if (ref) content.push({ type: 'image', data: base64(ref.data), mimeType: ref.mime })
      return { content }
    },
  ),

  tool(
    'render_views',
    `Renders objects from several fixed views (${REVIEW_VIEWS.join(', ')}) on a neutral backdrop, everything else hidden, without moving the user's viewport. Returns one contact sheet per mode: "clay" (plain grey material: judge the shape) and/or "textured" (real materials). Use it to review a model from all sides.`,
    z.object({ ids: z.array(z.string()).min(1).optional(), views: z.array(z.enum(REVIEW_VIEWS)).optional(), mode: z.enum(['clay', 'textured', 'both']).optional(), size: z.number().int().min(128).max(1024).optional() }),
    {
      properties: {
        ids: { ...idsSchema, description: 'default: the selection' },
        views: { type: 'array', items: { type: 'string', enum: [...REVIEW_VIEWS] }, description: 'default: all six' },
        mode: { type: 'string', enum: ['clay', 'textured', 'both'], description: 'default textured' },
        size: { type: 'integer', minimum: 128, maximum: 1024, description: 'pixels per view, default 384' },
      },
    },
    async (a) => {
      const scene = getScene()
      const ids = a.ids ?? doc().selection.ids
      if (!ids.length) throw new ToolError('Nothing to render: pass ids or select objects.')
      for (const id of ids) node(scene, id)
      const mode = a.mode ?? 'textured'
      const modes = mode === 'both' ? (['clay', 'textured'] as const) : ([mode] as const)
      const sheets = await new Promise<Blob[] | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 30_000)
        coreEvents.emit('viewport:review-views', { nodeIds: ids, views: normalizeViews(a.views), size: a.size ?? 384, modes, resolve: (r) => (clearTimeout(timer), resolve(r)) })
      })
      if (!sheets?.length) throw new ToolError('The viewport is not available or the objects have no visible geometry.')
      const content: ToolResult['content'] = []
      for (const sheet of sheets) content.push({ type: 'image', data: base64(new Uint8Array(await sheet.arrayBuffer())), mimeType: 'image/png' })
      return { content }
    },
  ),

  tool(
    'generate_model',
    "Generates a new 3D model from a description with the local AI engine (text → 3D, the project's style is added). Takes one to several minutes and uses the GPU. With replace_id the new model takes that object's place and the old one is deleted. Returns the new root ids. Fails if the engine is not installed or another AI task is running.",
    z.object({ prompt: z.string().min(3).max(400), seed: z.number().int().min(0).max(2_147_483_647).optional(), replace_id: z.string().optional() }),
    {
      properties: {
        prompt: { type: 'string', description: 'English works best: one object, its parts, materials and colours' },
        seed: { type: 'integer', minimum: 0, description: 'another seed gives another variation' },
        replace_id: { type: 'string' },
      },
      required: ['prompt'],
    },
    async (a) => {
      if (a.replace_id) node(getScene(), a.replace_id)
      const r = await tryExclusiveAiTask('generate', () => generateForAgent({ prompt: a.prompt, ...(a.seed !== undefined ? { seed: a.seed } : {}), ...(a.replace_id ? { replaceId: a.replace_id } : {}) }))
      if ('busy' in r) return fail(busyText(r.busy))
      const out = r.value
      if ('refused' in out) return fail(refusal(out.refused))
      if ('cancelled' in out) return fail('The generation was cancelled or failed (see the ForMax notifications).')
      return text(JSON.stringify({ ids: out.rootIds }))
    },
  ),

  tool(
    'texture_model',
    "Paints a texture on a model with the local AI engine from its reference image. redraw_reference true (or a model without one) first draws a new reference from description (or the stored prompt) in the project's style. Takes a few minutes and uses the GPU.",
    z.object({ id: z.string(), description: z.string().min(3).max(400).optional(), redraw_reference: z.boolean().optional() }),
    {
      properties: { id: { type: 'string' }, description: { type: 'string' }, redraw_reference: { type: 'boolean' } },
      required: ['id'],
    },
    async (a) => {
      node(getScene(), a.id)
      const r = await tryExclusiveAiTask('texture', () => textureNode({ nodeId: a.id, interactive: false, ...(a.description ? { description: a.description } : {}), ...(a.redraw_reference ? { redraw: true } : {}) }))
      if ('busy' in r) return fail(busyText(r.busy))
      const out = r.value
      if ('refused' in out) return fail(refusal(out.refused))
      if ('cancelled' in out) return fail('The texturing was cancelled or failed (see the ForMax notifications).')
      return text(JSON.stringify({ id: out.nodeId, textured: true }))
    },
  ),

  tool(
    'set_generation_prompt',
    'Writes a description into the text box of the AI workspace (for the user to generate from). Does not change the scene.',
    z.object({ prompt: z.string().min(3).max(1000) }),
    { properties: { prompt: { type: 'string' } }, required: ['prompt'] },
    (a) => {
      const ai = useAiStore.getState()
      ai.setTab('text')
      ai.setPrompt(a.prompt.trim())
      return text('ok')
    },
  ),

  tool(
    'capture_viewport',
    'Returns a PNG image of the 3D viewport so you can check your work. Optionally frames some objects and/or looks from a preset view.',
    z.object({ frame_ids: z.array(z.string()).optional(), view: z.enum(['front', 'back', 'left', 'right', 'top', 'bottom']).optional() }),
    { properties: { frame_ids: { type: 'array', items: { type: 'string' } }, view: { type: 'string', enum: ['front', 'back', 'left', 'right', 'top', 'bottom'] } } },
    async (a) => {
      if (a.view) coreEvents.emit('viewport:view', { preset: a.view })
      if (a.frame_ids) coreEvents.emit('viewport:frame', { nodeIds: a.frame_ids })
      const url = await new Promise<string | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), 3000)
        coreEvents.emit('viewport:capture', { resolve: (u) => (clearTimeout(timer), resolve(u)) })
      })
      if (!url) throw new ToolError('The viewport is not available')
      return { content: [{ type: 'image', data: url.replace(/^data:image\/png;base64,/, ''), mimeType: 'image/png' }] }
    },
  ),
]

export const toolByName = (name: string) => SCENE_TOOLS.find((t) => t.name === name)

/** Tool list in MCP format. */
export const mcpToolList = () => SCENE_TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
