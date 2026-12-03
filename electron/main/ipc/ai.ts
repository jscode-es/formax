import { ipcMain } from 'electron'
import { z } from 'zod'
import { IpcChannels } from '../../../shared/ipc/channels'
import type { AiGenerateRequest } from '../../../shared/types/ai'
import { hunyuanGenerate, hunyuanHealth } from '../ai/hunyuan'
import { trellisGenerate, trellisHealth } from '../ai/trellis'

/** Local AI providers are called from the main process (no CORS, renderer never touches the network). */
const urlSchema = z
  .string()
  .max(500)
  .refine((u) => /^https?:\/\//i.test(u), 'Only http(s) URLs')
const providerSchema = z.enum(['hunyuan3d', 'trellis'])
const requestSchema = z.object({
  jobId: z.string().min(1).max(100),
  provider: providerSchema,
  baseUrl: urlSchema,
  mode: z.enum(['single', 'multiview', 'text']),
  images: z
    .array(z.object({ view: z.enum(['front', 'back', 'left', 'right', 'top']), mime: z.string().max(50), data: z.instanceof(Uint8Array) }))
    .max(8),
  prompt: z.string().max(2000).optional(),
  params: z.object({
    seed: z.number().int().min(0),
    steps: z.number().int().min(1).max(200),
    guidance: z.number().min(0).max(50),
    octreeResolution: z.number().int().min(64).max(1024),
    texture: z.boolean(),
    faceCount: z.number().int().min(0).max(10_000_000),
    textureSize: z.number().int().min(256).max(8192),
  }),
})

const running = new Map<string, AbortController>()

export function registerAiHandlers(): void {
  ipcMain.handle(IpcChannels.aiHealth, (_e, rawProvider: unknown, rawUrl: unknown) => {
    const provider = providerSchema.parse(rawProvider)
    const url = urlSchema.parse(rawUrl)
    return provider === 'hunyuan3d' ? hunyuanHealth(url) : trellisHealth(url)
  })

  ipcMain.handle(IpcChannels.aiGenerate, async (e, raw: unknown) => {
    const req = requestSchema.parse(raw) as AiGenerateRequest
    const controller = new AbortController()
    running.set(req.jobId, controller)
    const onStage = (stageKey: string, progress: number | null) => {
      if (!e.sender.isDestroyed()) e.sender.send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey, progress })
    }
    try {
      return req.provider === 'hunyuan3d'
        ? await hunyuanGenerate(req, controller.signal, onStage)
        : await trellisGenerate(req, controller.signal, onStage)
    } finally {
      running.delete(req.jobId)
    }
  })

  ipcMain.on(IpcChannels.aiCancel, (_e, rawId: unknown) => {
    running.get(z.string().parse(rawId))?.abort()
  })
}
