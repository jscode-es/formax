/**
 * Cloud 3D generation services (Tripo, Meshy, Rodin) — optional, with the user's own API key.
 * Pure: how each API is called and how its answers are read, plus a runner that takes `fetch`
 * as a parameter, so everything is tested without network. The main process wires real fetch.
 *
 * API references (checked 2026-12):
 *  - Meshy v2: https://docs.meshy.ai/en/api/v2 (image-to-3d, multi-image-to-3d, text-to-3d, tasks/:id)
 *  - Tripo v2: https://api.tripo3d.ai/v2/openapi (upload, task, task/:id)
 *  - Rodin Gen-2: https://api.hyper3d.com/api/v2 (rodin, status, download)
 */
import type { AiGenerateRequest, AiImageInput } from '../types/ai'

export const REMOTE_PROVIDERS = ['tripo', 'meshy', 'rodin'] as const
export type RemoteAiProviderId = (typeof REMOTE_PROVIDERS)[number]
/** Secrets kept encrypted by the main process: cloud API keys and the Hugging Face token (ADR 0028). */
export type StoredKeyId = RemoteAiProviderId | 'huggingface'
export const isRemoteProvider = (id: string): id is RemoteAiProviderId => (REMOTE_PROVIDERS as readonly string[]).includes(id)

/** Hosts the API calls may go to (never a host taken from a response). */
export const API_BASE: Record<RemoteAiProviderId, string> = {
  tripo: 'https://api.tripo3d.ai/v2/openapi',
  meshy: 'https://api.meshy.ai/openapi/v2',
  rodin: 'https://api.hyper3d.com/api/v2',
}

/** Tripo's v3 API (texturing a mesh of the user's: upload + texture). Global host. */
export const TRIPO_V3 = 'https://openapi.tripo3d.ai/v3'

/** Every base an API call of this provider may start with. */
export const API_BASES: Record<RemoteAiProviderId, readonly string[]> = {
  tripo: [API_BASE.tripo, TRIPO_V3],
  meshy: [API_BASE.meshy],
  rodin: [API_BASE.rodin],
}

/** Cloud services that can paint a texture on an existing mesh. */
export const REMOTE_TEXTURE_PROVIDERS = ['meshy', 'tripo'] as const
export type RemoteTextureProviderId = (typeof REMOTE_TEXTURE_PROVIDERS)[number]
export const isRemoteTextureProvider = (id: string): id is RemoteTextureProviderId => (REMOTE_TEXTURE_PROVIDERS as readonly string[]).includes(id)

/** Texture an existing mesh in the cloud: the GLB plus a reference image or a description. */
export interface RemoteTextureRequest {
  mesh: Uint8Array
  image?: { mime: string; data: Uint8Array }
  prompt?: string
}

/** An HTTP call to make. `form` = multipart (files as bytes). */
export interface HttpCall {
  method: 'GET' | 'POST'
  url: string
  json?: unknown
  form?: { name: string; value: string | { mime: string; data: Uint8Array; filename: string } }[]
}

export type TaskState = { state: 'pending' | 'running'; progress: number | null } | { state: 'done'; modelUrl: string } | { state: 'failed'; error: string }

export class RemoteAiError extends Error {}

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {})
const str = (v: unknown): string | null => (typeof v === 'string' && v.length ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/jpg': 'jpeg', 'image/webp': 'webp' }
export const imageExt = (mime: string): string => EXT[mime.toLowerCase()] ?? 'png'

export function dataUri(img: { mime: string; data: Uint8Array }): string {
  let binary = ''
  for (let i = 0; i < img.data.length; i += 0x8000) binary += String.fromCharCode(...img.data.subarray(i, i + 0x8000))
  return `data:${img.mime};base64,${btoa(binary)}`
}

/** Front first, then the rest in a stable order (Meshy, Rodin read the first image as the front). */
export function orderedViews(images: readonly AiImageInput[]): AiImageInput[] {
  const order = ['front', 'left', 'back', 'right', 'top']
  return [...images].sort((a, b) => order.indexOf(a.view) - order.indexOf(b.view))
}

function needInput(req: AiGenerateRequest): void {
  if (req.mode === 'text' ? !req.prompt?.trim() : !req.images.length) throw new RemoteAiError('Missing prompt or images')
}

// ── Meshy ────────────────────────────────────────────────────────────────
export function meshySubmit(req: AiGenerateRequest): HttpCall {
  needInput(req)
  const p = req.params
  const common: Json = {
    should_texture: p.texture,
    ...(p.texture ? { texture_model: 'meshy-7', enable_pbr: true } : {}),
    ...(p.faceCount > 0 ? { should_remesh: true, target_polycount: clamp(Math.round(p.faceCount), 100, 300_000) } : {}),
    target_formats: ['glb'],
  }
  if (req.mode === 'text') return { method: 'POST', url: `${API_BASE.meshy}/text-to-3d`, json: { prompt: req.prompt!.trim().slice(0, 800), ...common } }
  const views = orderedViews(req.images)
  if (req.mode === 'multiview' && views.length > 1) return { method: 'POST', url: `${API_BASE.meshy}/multi-image-to-3d`, json: { image_urls: views.slice(0, 4).map(dataUri), ...common } }
  return { method: 'POST', url: `${API_BASE.meshy}/image-to-3d`, json: { image_url: dataUri(views[0]!), ...common } }
}

export function meshyTaskId(res: unknown): string {
  const id = str(obj(res).id) ?? str(obj(res).result)
  if (!id) throw new RemoteAiError(meshyError(res) ?? 'Meshy did not return a task id')
  return id
}

export const meshyStatusCall = (id: string): HttpCall => ({ method: 'GET', url: `${API_BASE.meshy}/tasks/${encodeURIComponent(id)}` })

function meshyError(res: unknown): string | null {
  const r = obj(res)
  return str(obj(r.task_error).message) ?? str(r.message) ?? null
}

export function meshyStatus(res: unknown): TaskState {
  const r = obj(res)
  const status = str(r.status)
  const progress = num(r.progress)
  if (status === 'SUCCEEDED') {
    const glb = str(obj(obj(r.output).model_urls).glb) ?? str(obj(r.model_urls).glb)
    return glb ? { state: 'done', modelUrl: glb } : { state: 'failed', error: 'Meshy finished without a GLB' }
  }
  if (status === 'FAILED' || status === 'CANCELED' || status === 'EXPIRED') return { state: 'failed', error: meshyError(res) ?? `Meshy task ${status.toLowerCase()}` }
  return { state: status === 'IN_PROGRESS' ? 'running' : 'pending', progress: progress === null ? null : clamp(progress / 100, 0, 1) }
}

// ── Tripo ────────────────────────────────────────────────────────────────
export const tripoUploadCall = (img: AiImageInput): HttpCall => ({
  method: 'POST',
  url: `${API_BASE.tripo}/upload`,
  form: [{ name: 'file', value: { mime: img.mime, data: img.data, filename: `${img.view}.${imageExt(img.mime)}` } }],
})

function tripoData(res: unknown): Json {
  const r = obj(res)
  if (num(r.code) !== 0) throw new RemoteAiError(str(r.message) ?? str(r.suggestion) ?? `Tripo error ${String(r.code ?? '')}`.trim())
  return obj(r.data)
}

export function tripoUploadToken(res: unknown): string {
  const d = tripoData(res)
  const token = str(d.image_token) ?? str(d.file_token)
  if (!token) throw new RemoteAiError('Tripo did not return a file token')
  return token
}

/** Tripo's multiview order: front, left, back, right (missing views are empty objects). */
export function tripoSubmit(req: AiGenerateRequest, tokens: ReadonlyMap<AiImageInput['view'], { token: string; type: string }>): HttpCall {
  needInput(req)
  const p = req.params
  const common: Json = { texture: p.texture, pbr: p.texture, model_seed: p.seed % 2_147_483_647, ...(p.faceCount > 0 ? { face_limit: Math.round(p.faceCount) } : {}) }
  const file = (view: AiImageInput['view']) => {
    const f = tokens.get(view)
    return f ? { type: f.type, file_token: f.token } : {}
  }
  let body: Json
  if (req.mode === 'text') body = { type: 'text_to_model', prompt: req.prompt!.trim().slice(0, 1024), ...(req.negative?.trim() ? { negative_prompt: req.negative.trim().slice(0, 255) } : {}) }
  else if (req.mode === 'multiview' && tokens.size > 1) body = { type: 'multiview_to_model', files: (['front', 'left', 'back', 'right'] as const).map(file) }
  else {
    const first = orderedViews(req.images)[0]!
    body = { type: 'image_to_model', file: file(first.view) }
  }
  return { method: 'POST', url: `${API_BASE.tripo}/task`, json: { ...body, ...common } }
}

export function tripoTaskId(res: unknown): string {
  const id = str(tripoData(res).task_id)
  if (!id) throw new RemoteAiError('Tripo did not return a task id')
  return id
}

export const tripoStatusCall = (id: string): HttpCall => ({ method: 'GET', url: `${API_BASE.tripo}/task/${encodeURIComponent(id)}` })

export function tripoStatus(res: unknown): TaskState {
  const d = tripoData(res)
  const status = str(d.status)
  if (status === 'success') {
    const out = obj(d.output)
    const url = str(out.pbr_model) ?? str(out.model) ?? str(out.base_model)
    return url ? { state: 'done', modelUrl: url } : { state: 'failed', error: 'Tripo finished without a model' }
  }
  if (status && ['failed', 'cancelled', 'banned', 'expired', 'unknown'].includes(status)) return { state: 'failed', error: `Tripo task ${status}` }
  const progress = num(d.progress)
  return { state: status === 'running' ? 'running' : 'pending', progress: progress === null ? null : clamp(progress / 100, 0, 1) }
}

// ── Rodin (Hyper3D) ─────────────────────────────────────────────────────
export function rodinSubmit(req: AiGenerateRequest): HttpCall {
  needInput(req)
  const p = req.params
  const form: NonNullable<HttpCall['form']> = [
    { name: 'tier', value: 'Gen-2' },
    { name: 'geometry_file_format', value: 'glb' },
    { name: 'seed', value: String(p.seed % 65536) },
  ]
  if (p.texture) form.push({ name: 'material', value: 'PBR' })
  if (req.prompt?.trim()) form.push({ name: 'prompt', value: req.prompt.trim().slice(0, 2000) })
  if (req.mode !== 'text') {
    const views = req.mode === 'multiview' ? orderedViews(req.images).slice(0, 5) : orderedViews(req.images).slice(0, 1)
    for (const img of views) form.push({ name: 'images', value: { mime: img.mime, data: img.data, filename: `${img.view}.${imageExt(img.mime)}` } })
  }
  return { method: 'POST', url: `${API_BASE.rodin}/rodin`, form }
}

export function rodinTask(res: unknown): { uuid: string; subscriptionKey: string } {
  const r = obj(res)
  const uuid = str(r.uuid)
  const key = str(obj(r.jobs).subscription_key)
  if (!uuid || !key) throw new RemoteAiError(str(r.error) ?? str(r.message) ?? 'Rodin did not return a task')
  return { uuid, subscriptionKey: key }
}

export const rodinStatusCall = (subscriptionKey: string): HttpCall => ({ method: 'POST', url: `${API_BASE.rodin}/status`, json: { subscription_key: subscriptionKey } })
export const rodinDownloadCall = (uuid: string): HttpCall => ({ method: 'POST', url: `${API_BASE.rodin}/download`, json: { task_uuid: uuid } })

/** Rodin runs several jobs per task: done when all are, failed when any is. No percentage. */
export function rodinStatus(res: unknown): { state: 'pending' | 'running' | 'done' } | { state: 'failed'; error: string } {
  const jobs = Array.isArray(obj(res).jobs) ? (obj(res).jobs as unknown[]).map((j) => str(obj(j).status)) : []
  if (!jobs.length) {
    const err = str(obj(res).error)
    return err ? { state: 'failed', error: err } : { state: 'pending' }
  }
  if (jobs.some((s) => s === 'Failed')) return { state: 'failed', error: 'Rodin generation failed' }
  if (jobs.every((s) => s === 'Done')) return { state: 'done' }
  return { state: jobs.some((s) => s === 'Generating') ? 'running' : 'pending' }
}

export function rodinModelUrl(res: unknown): string {
  const list = Array.isArray(obj(res).list) ? (obj(res).list as unknown[]).map(obj) : []
  const glb = list.find((f) => str(f.name)?.toLowerCase().endsWith('.glb')) ?? list[0]
  const url = glb ? str(glb.url) : null
  if (!url) throw new RemoteAiError('Rodin finished without a GLB')
  return url
}

// ── Texturing an existing mesh ──────────────────────────────────────────
function needLook(req: RemoteTextureRequest): void {
  if (!req.mesh.byteLength) throw new RemoteAiError('Missing mesh')
  if (!req.image && !req.prompt?.trim()) throw new RemoteAiError('Missing reference image or description')
}

/** Meshy Retexture: the GLB inline (data URI, ≤ 100 MB), an image or a description, PBR maps. */
export function meshyRetexture(req: RemoteTextureRequest): HttpCall {
  needLook(req)
  if (req.mesh.byteLength > 100 * 1024 * 1024) throw new RemoteAiError('The model is too large for Meshy (100 MB)')
  return {
    method: 'POST',
    url: `${API_BASE.meshy}/retexture`,
    json: {
      model_url: dataUri({ mime: 'model/gltf-binary', data: req.mesh }),
      ...(req.image ? { texture_image_url: dataUri(req.image) } : { texture_prompt: req.prompt!.trim().slice(0, 800) }),
      texture_model: 'meshy-7',
      enable_pbr: true,
      uv_mode: 'auto',
      target_formats: ['glb'],
    },
  }
}

export const tripoV3UploadCall = (file: { mime: string; data: Uint8Array; filename: string }): HttpCall => ({
  method: 'POST',
  url: `${TRIPO_V3}/files`,
  form: [{ name: 'file', value: file }],
})

export function tripoV3FileToken(res: unknown): string {
  const token = str(tripoData(res).file_token)
  if (!token) throw new RemoteAiError('Tripo did not return a file token')
  return token
}

export function tripoV3Texture(meshToken: string, look: { imageToken: string } | { text: string }): HttpCall {
  return {
    method: 'POST',
    url: `${TRIPO_V3}/models/texture`,
    json: {
      input: meshToken,
      texture_prompt: 'imageToken' in look ? { image: look.imageToken } : { text: look.text.trim().slice(0, 1024) },
      pbr: true,
      texture_quality: 'standard',
      // Uploaded meshes have no source image to align to.
      texture_alignment: 'geometry',
    },
  }
}

export const tripoV3StatusCall = (id: string): HttpCall => ({ method: 'GET', url: `${TRIPO_V3}/tasks/${encodeURIComponent(id)}` })

export function tripoV3Status(res: unknown): TaskState {
  const d = tripoData(res)
  const status = str(d.status)
  if (status === 'success') {
    const url = str(obj(d.output).model_url) ?? str(obj(d.output).pbr_model) ?? str(obj(d.output).model)
    return url ? { state: 'done', modelUrl: url } : { state: 'failed', error: 'Tripo finished without a model' }
  }
  if (status && ['failed', 'cancelled', 'banned', 'expired'].includes(status)) return { state: 'failed', error: str(d.error_message) ?? `Tripo task ${status}` }
  const progress = num(d.progress)
  return { state: status === 'running' ? 'running' : 'pending', progress: progress === null ? null : clamp(progress / 100, 0, 1) }
}

// ── Runner ───────────────────────────────────────────────────────────────
export interface RemoteDeps {
  /** Performs an API call with the user's key; returns the parsed JSON and the Retry-After seconds. */
  call: (call: HttpCall) => Promise<{ json: unknown; retryAfter: number | null }>
  /** Downloads the result (https only; the main process checks size and time). */
  download: (url: string) => Promise<Uint8Array>
  sleep: (ms: number, signal: AbortSignal) => Promise<void>
  onProgress: (progress: number | null) => void
  signal: AbortSignal
  /** Gives up after this long (default 30 min). */
  timeoutMs?: number
  now?: () => number
}

const POLL_MS = 4000

function checkAbort(signal: AbortSignal): void {
  if (signal.aborted) throw new RemoteAiError('cancelled')
}

/** Polls a task until it is done (returns the model URL) or failed (throws), reporting progress. */
async function pollTask(deps: RemoteDeps, status: () => Promise<{ state: TaskState; retryAfter: number | null }>): Promise<string> {
  const now = deps.now ?? Date.now
  const deadline = now() + (deps.timeoutMs ?? 30 * 60 * 1000)
  let retry: number | null = null
  for (;;) {
    checkAbort(deps.signal)
    if (now() > deadline) throw new RemoteAiError('timeout')
    await deps.sleep(retry !== null ? clamp(retry * 1000, 1000, 30_000) : POLL_MS, deps.signal)
    checkAbort(deps.signal)
    const res = await status()
    retry = res.retryAfter
    const s = res.state
    if (s.state === 'done') return s.modelUrl
    if (s.state === 'failed') throw new RemoteAiError(s.error)
    deps.onProgress(s.progress)
  }
}

/** Paints a texture on an existing mesh in the cloud and downloads the textured GLB. */
export async function runRemoteTexture(provider: RemoteTextureProviderId, req: RemoteTextureRequest, deps: RemoteDeps): Promise<Uint8Array> {
  deps.onProgress(null)
  if (provider === 'meshy') {
    const id = meshyTaskId((await deps.call(meshyRetexture(req))).json)
    return deps.download(
      await pollTask(deps, async () => {
        const res = await deps.call(meshyStatusCall(id))
        return { state: meshyStatus(res.json), retryAfter: res.retryAfter }
      }),
    )
  }
  needLook(req)
  checkAbort(deps.signal)
  const meshToken = tripoV3FileToken((await deps.call(tripoV3UploadCall({ mime: 'model/gltf-binary', data: req.mesh, filename: 'model.glb' }))).json)
  let look: { imageToken: string } | { text: string }
  if (req.image) {
    checkAbort(deps.signal)
    look = { imageToken: tripoV3FileToken((await deps.call(tripoV3UploadCall({ ...req.image, filename: `reference.${imageExt(req.image.mime)}` }))).json) }
  } else look = { text: req.prompt! }
  const id = str(tripoData((await deps.call(tripoV3Texture(meshToken, look))).json).task_id)
  if (!id) throw new RemoteAiError('Tripo did not return a task id')
  return deps.download(
    await pollTask(deps, async () => {
      const res = await deps.call(tripoV3StatusCall(id))
      return { state: tripoV3Status(res.json), retryAfter: res.retryAfter }
    }),
  )
}

/** Submits, polls until done and downloads the GLB. Throws RemoteAiError with the service's reason. */
export async function runRemoteGeneration(provider: RemoteAiProviderId, req: AiGenerateRequest, deps: RemoteDeps): Promise<Uint8Array> {
  const now = deps.now ?? Date.now
  const deadline = now() + (deps.timeoutMs ?? 30 * 60 * 1000)
  const wait = async (retryAfter: number | null) => {
    checkAbort(deps.signal)
    if (now() > deadline) throw new RemoteAiError('timeout')
    await deps.sleep(retryAfter !== null ? clamp(retryAfter * 1000, 1000, 30_000) : POLL_MS, deps.signal)
    checkAbort(deps.signal)
  }
  deps.onProgress(null)

  if (provider === 'meshy') {
    const id = meshyTaskId((await deps.call(meshySubmit(req))).json)
    let retry: number | null = null
    for (;;) {
      await wait(retry)
      const res = await deps.call(meshyStatusCall(id))
      retry = res.retryAfter
      const s = meshyStatus(res.json)
      if (s.state === 'done') return deps.download(s.modelUrl)
      if (s.state === 'failed') throw new RemoteAiError(s.error)
      deps.onProgress(s.progress)
    }
  }

  if (provider === 'tripo') {
    const tokens = new Map<AiImageInput['view'], { token: string; type: string }>()
    if (req.mode !== 'text') {
      const views = req.mode === 'multiview' ? orderedViews(req.images).filter((i) => i.view !== 'top').slice(0, 4) : orderedViews(req.images).slice(0, 1)
      for (const img of views) {
        checkAbort(deps.signal)
        tokens.set(img.view, { token: tripoUploadToken((await deps.call(tripoUploadCall(img))).json), type: imageExt(img.mime) })
      }
    }
    const id = tripoTaskId((await deps.call(tripoSubmit(req, tokens))).json)
    for (;;) {
      await wait(null)
      const s = tripoStatus((await deps.call(tripoStatusCall(id))).json)
      if (s.state === 'done') return deps.download(s.modelUrl)
      if (s.state === 'failed') throw new RemoteAiError(s.error)
      deps.onProgress(s.progress)
    }
  }

  const task = rodinTask((await deps.call(rodinSubmit(req))).json)
  for (;;) {
    await wait(null)
    const s = rodinStatus((await deps.call(rodinStatusCall(task.subscriptionKey))).json)
    if (s.state === 'failed') throw new RemoteAiError(s.error)
    if (s.state === 'done') return deps.download(rodinModelUrl((await deps.call(rodinDownloadCall(task.uuid))).json))
  }
}
