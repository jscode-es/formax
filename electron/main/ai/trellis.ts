import type { AiGenerateRequest, AiHealth } from '../../../shared/types/ai'

/**
 * TRELLIS local Gradio app (app.py, default port 7860), two steps in one session:
 *   /image_to_3d(image, multiimages, seed, ss_guidance_strength, ss_sampling_steps,
 *                slat_guidance_strength, slat_sampling_steps, multiimage_algo)
 *   /extract_glb(mesh_simplify, texture_size) → [model3d, download]
 * Endpoint names can differ between TRELLIS versions; adjust here if needed.
 */
type GradioModule = typeof import('@gradio/client')
let gradio: Promise<GradioModule> | null = null
const loadGradio = () => (gradio ??= import('@gradio/client'))

export async function trellisHealth(baseUrl: string): Promise<AiHealth> {
  try {
    const { Client } = await loadGradio()
    const client = await Promise.race([
      Client.connect(baseUrl),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
    ])
    client.close()
    return { ok: true }
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) }
  }
}

interface FileOutput {
  url?: string
  path?: string
}

export async function trellisGenerate(
  req: AiGenerateRequest,
  signal: AbortSignal,
  onStage: (stageKey: string, progress: number | null) => void,
): Promise<Uint8Array> {
  if (!req.images.length) throw new Error('TRELLIS needs at least one image')
  const { Client, handle_file } = await loadGradio()
  onStage('ai.stages.connecting', null)
  const client = await Client.connect(req.baseUrl)
  const abort = () => client.close()
  signal.addEventListener('abort', abort, { once: true })
  try {
    const blob = (i: (typeof req.images)[number]) => handle_file(new Blob([Buffer.from(i.data)], { type: i.mime }))
    const [first, ...rest] = req.images
    try {
      await client.predict('/start_session', {})
    } catch {
      // older/newer TRELLIS builds have no explicit session start
    }

    onStage('ai.stages.generating', null)
    await client.predict('/image_to_3d', {
      image: blob(first!),
      multiimages: req.mode === 'multiview' ? req.images.map((i) => ({ image: blob(i), caption: null })) : [],
      seed: req.params.seed,
      ss_guidance_strength: 7.5,
      ss_sampling_steps: req.params.steps,
      slat_guidance_strength: req.params.guidance,
      slat_sampling_steps: req.params.steps,
      multiimage_algo: rest.length ? 'stochastic' : 'stochastic',
    })
    if (signal.aborted) throw new Error('cancelled')

    onStage('ai.stages.extracting', null)
    const out = await client.predict('/extract_glb', { mesh_simplify: 0.95, texture_size: req.params.textureSize })
    const files = out.data as (FileOutput | null)[]
    const file = files.find((f) => f?.url)
    if (!file?.url) throw new Error('TRELLIS did not return a GLB')

    onStage('ai.stages.downloading', 1)
    const res = await fetch(file.url, { signal })
    if (!res.ok) throw new Error(`TRELLIS download failed: HTTP ${res.status}`)
    return new Uint8Array(await res.arrayBuffer())
  } finally {
    signal.removeEventListener('abort', abort)
    client.close()
  }
}
