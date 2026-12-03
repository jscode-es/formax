import type { AiGenerateRequest, AiHealth } from '../../../shared/types/ai'

/**
 * Hunyuan3D-2 local API server (api_server.py, default port 8081):
 *   POST /send  {image, seed, octree_resolution, num_inference_steps, guidance_scale, texture, face_count, type} → {uid}
 *   GET  /status/{uid} → {status: 'processing'} | {status: 'completed', model_base64}
 * Text-to-3D is not usable in the stock server (its text pipeline is disabled).
 */
const POLL_MS = 1500

const join = (base: string, path: string) => `${base.replace(/\/+$/, '')}${path}`

export async function hunyuanHealth(baseUrl: string): Promise<AiHealth> {
  try {
    const res = await fetch(join(baseUrl, '/status/formax-healthcheck'), { signal: AbortSignal.timeout(3000) })
    return res.ok ? { ok: true } : { ok: false, message: `HTTP ${res.status}` }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
}

export async function hunyuanGenerate(
  req: AiGenerateRequest,
  signal: AbortSignal,
  onStage: (stageKey: string, progress: number | null) => void,
): Promise<Uint8Array> {
  const image = req.images.find((i) => i.view === 'front') ?? req.images[0]
  if (!image) throw new Error('Hunyuan3D-2 needs an image (text-to-3D is disabled in its API server)')

  onStage('ai.stages.uploading', null)
  const body = {
    image: Buffer.from(image.data).toString('base64'),
    seed: req.params.seed,
    octree_resolution: req.params.octreeResolution,
    num_inference_steps: req.params.steps,
    guidance_scale: req.params.guidance,
    texture: req.params.texture,
    face_count: req.params.faceCount,
    type: 'glb',
  }
  const sent = await fetch(join(req.baseUrl, '/send'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!sent.ok) throw new Error(`Hunyuan3D-2 /send failed: HTTP ${sent.status}`)
  const { uid } = (await sent.json()) as { uid?: string }
  if (!uid) throw new Error('Hunyuan3D-2 did not return a job id')

  onStage('ai.stages.generating', null)
  for (;;) {
    await new Promise((r) => setTimeout(r, POLL_MS))
    if (signal.aborted) throw new Error('cancelled')
    const res = await fetch(join(req.baseUrl, `/status/${encodeURIComponent(uid)}`), { signal })
    if (!res.ok) throw new Error(`Hunyuan3D-2 /status failed: HTTP ${res.status}`)
    const status = (await res.json()) as { status?: string; model_base64?: string }
    if (status.status === 'completed' && status.model_base64) {
      onStage('ai.stages.downloading', 1)
      return new Uint8Array(Buffer.from(status.model_base64, 'base64'))
    }
  }
}
