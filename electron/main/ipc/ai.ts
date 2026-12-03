import { ipcMain } from 'electron'
import { z } from 'zod'
import { IpcChannels } from '../../../shared/ipc/channels'
import type { AiGenerateRequest } from '../../../shared/types/ai'
import type { ManagedModelId } from '../../../shared/types/ai-models'
import { hunyuanGenerate } from '../ai/hunyuan'
import { ensureEngine, isRunning, stopEngine } from '../ai/runtime/engine'
import { cancelInstall, installModel, modelStatus, removeModel } from '../ai/runtime/installer'
import { MANAGED_MODELS } from '../ai/runtime/models'
import { trellisGenerate } from '../ai/trellis'

/**
 * Local AI: models are downloaded and run by the app (see ai/runtime). The renderer never
 * touches the network or processes; it asks for generations and model installs.
 */
const PROVIDER_MODEL: Record<AiGenerateRequest['provider'], ManagedModelId> = {
  hunyuan3d: 'hunyuan3d-2mini',
  trellis: 'trellis-image-large',
}

const modelIdSchema = z.enum(['hunyuan3d-2mini', 'trellis-image-large'])
const requestSchema = z.object({
  jobId: z.string().min(1).max(100),
  provider: z.enum(['hunyuan3d', 'trellis']),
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
  ipcMain.handle(IpcChannels.aiModelsList, async () =>
    Promise.all(MANAGED_MODELS.map(async (info) => ({ info, status: await modelStatus(info.id, isRunning(info.id)) }))),
  )

  ipcMain.handle(IpcChannels.aiModelsInstall, async (e, rawId: unknown) => {
    const id = modelIdSchema.parse(rawId)
    await installModel(id, (p) => !e.sender.isDestroyed() && e.sender.send(IpcChannels.aiModelsProgress, p))
  })

  ipcMain.on(IpcChannels.aiModelsCancel, (_e, rawId: unknown) => cancelInstall(modelIdSchema.parse(rawId)))

  ipcMain.handle(IpcChannels.aiModelsRemove, async (_e, rawId: unknown) => {
    const id = modelIdSchema.parse(rawId)
    stopEngine(id)
    await removeModel(id)
  })

  ipcMain.on(IpcChannels.aiModelsStop, (_e, rawId: unknown) => stopEngine(modelIdSchema.parse(rawId)))

  ipcMain.handle(IpcChannels.aiGenerate, async (e, raw: unknown) => {
    const req = requestSchema.parse(raw) as AiGenerateRequest
    const controller = new AbortController()
    running.set(req.jobId, controller)
    const onStage = (stageKey: string, progress: number | null) => {
      if (!e.sender.isDestroyed()) e.sender.send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey, progress })
    }
    try {
      onStage('ai.stages.starting', null)
      const baseUrl = await ensureEngine(PROVIDER_MODEL[req.provider])
      if (controller.signal.aborted) throw new Error('cancelled')
      const engineReq = { ...req, baseUrl }
      return req.provider === 'hunyuan3d'
        ? await hunyuanGenerate(engineReq, controller.signal, onStage)
        : await trellisGenerate(engineReq, controller.signal, onStage)
    } finally {
      running.delete(req.jobId)
    }
  })

  ipcMain.on(IpcChannels.aiCancel, (_e, rawId: unknown) => {
    running.get(z.string().parse(rawId))?.abort()
  })
}
