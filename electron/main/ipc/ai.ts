import { ipcMain } from 'electron'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { IpcChannels } from '../../../shared/ipc/channels'
import type { AiGenerateRequest, AiImageRequest, AiMotionRequest, AiPartsRequest, AiPoseRequest, AiTextureRequest } from '../../../shared/types/ai'
import { IMAGE_MODEL_IDS, type ImageModelId, type ManagedModelId } from '../../../shared/types/ai-models'
import { generateWithEngine, imageWithEngine, isRunning, motionWithEngine, partsWithEngine, poseWithEngine, stopEngine, textureWithEngine } from '../ai/runtime/engine'
import { cancelInstall, installModel, modelCompatibility, modelStatus, removeModel, requiredModels } from '../ai/runtime/installer'
import { MANAGED_MODELS, RECIPES } from '../ai/runtime/models'
import { isRemoteProvider, REMOTE_PROVIDERS, REMOTE_TEXTURE_PROVIDERS, type RemoteAiProviderId } from '../../../shared/ai/remote-providers'
import { generateRemote, textureRemote } from '../ai/remote/remote'
import { clearKey, KEY_IDS, keyStatus, setKey } from '../ai/remote/keys'

/**
 * Local AI: models are downloaded and run by the app (see ai/runtime). The renderer never
 * touches the network or processes; it asks for generations and model installs.
 */
const PROVIDER_MODEL: Record<Exclude<AiGenerateRequest['provider'], RemoteAiProviderId>, ManagedModelId> = {
  hunyuan3d: 'hunyuan3d-2mini',
  hunyuan3d21: 'hunyuan3d-21',
  trellis: 'trellis-image-large',
  trellis2: 'trellis2-image',
  triposg: 'triposg',
}

// Every recipe id (the list follows RECIPES: a new model can be installed without touching this file).
const modelIdSchema = z.enum(Object.keys(RECIPES) as [ManagedModelId, ...ManagedModelId[]])
const requestSchema = z.object({
  jobId: z.string().min(1).max(100),
  provider: z.enum(['hunyuan3d', 'hunyuan3d21', 'trellis', 'trellis2', 'triposg', ...REMOTE_PROVIDERS]),
  mode: z.enum(['single', 'multiview', 'text']),
  images: z
    .array(z.object({ view: z.enum(['front', 'back', 'left', 'right', 'top']), mime: z.string().max(50), data: z.instanceof(Uint8Array) }))
    .max(8),
  prompt: z.string().max(2000).optional(),
  negative: z.string().max(2000).optional(),
  params: z.object({
    seed: z.number().int().min(0),
    steps: z.number().int().min(1).max(200),
    guidance: z.number().min(0).max(50),
    octreeResolution: z.number().int().min(64).max(1024),
    texture: z.boolean(),
    faceCount: z.number().int().min(0).max(10_000_000),
    textureSize: z.number().int().min(256).max(8192),
    fast: z.boolean().optional(),
    resolution: z.union([z.literal(512), z.literal(1024), z.literal(1536)]).optional(),
  }),
})

const textureSchema = z.object({
  jobId: z.string().min(1).max(100),
  mesh: z.instanceof(Uint8Array).refine((b) => b.byteLength > 0 && b.byteLength < 512 * 1024 * 1024, 'mesh size'),
  image: z.object({ mime: z.string().max(50), data: z.instanceof(Uint8Array) }).optional(),
  prompt: z.string().trim().min(1).max(1000).optional(),
  provider: z.enum(REMOTE_TEXTURE_PROVIDERS).optional(),
  model: z.enum(['hunyuan3d-2paint', 'trellis2-texture']).optional(),
  params: z.object({ seed: z.number().int().min(0), textureSize: z.number().int().min(256).max(8192), delight: z.boolean(), resolution: z.union([z.literal(512), z.literal(1024)]).optional() }),
})

const imageSchema = z.object({
  jobId: z.string().min(1).max(100),
  model: z.enum(IMAGE_MODEL_IDS as unknown as [ImageModelId, ...ImageModelId[]]).optional(),
  prompt: z.string().trim().min(1).max(2000),
  negative: z.string().max(2000).optional(),
  seed: z.number().int().min(0),
  size: z.number().int().min(512).max(1536).multipleOf(64).optional(),
  styleImage: z
    .object({ mime: z.enum(['image/png', 'image/jpeg', 'image/webp']), data: z.instanceof(Uint8Array).refine((d) => d.byteLength > 0 && d.byteLength <= 8 * 1024 * 1024) })
    .optional(),
  styleStrength: z.number().min(0).max(1).optional(),
})

const running = new Map<string, AbortController>()

export function registerAiHandlers(): void {
  ipcMain.handle(IpcChannels.aiModelsList, async () =>
    Promise.all(
      MANAGED_MODELS.map(async (info) => {
        const compat = await modelCompatibility(info.id)
        return { info, compat, status: await modelStatus(info.id, isRunning(info.id), compat) }
      }),
    ),
  )

  ipcMain.handle(IpcChannels.aiModelsInstall, async (e, rawId: unknown) => {
    const id = modelIdSchema.parse(rawId)
    await installModel(id, (p) => !e.sender.isDestroyed() && e.sender.send(IpcChannels.aiModelsProgress, p))
  })

  ipcMain.on(IpcChannels.aiModelsCancel, (_e, rawId: unknown, discard: unknown) => cancelInstall(modelIdSchema.parse(rawId), discard === true))

  ipcMain.handle(IpcChannels.aiModelsRequired, () => requiredModels())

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
    const send = (channel: string, payload: unknown) => !e.sender.isDestroyed() && e.sender.send(channel, payload)
    try {
      send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'ai.stages.starting', progress: null })
      const provider = req.provider
      if (isRemoteProvider(provider)) {
        return await generateRemote(provider, req, (progress) => send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'ai.stages.cloud', progress }), controller.signal)
      }
      return await generateWithEngine(
        PROVIDER_MODEL[provider],
        req,
        (event) => {
          // Typed arrays are structured-cloned to the renderer.
          send(IpcChannels.aiEvent, event)
          if (event.type === 'stage') send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: `ai.stages.${event.stage}`, progress: event.progress })
        },
        controller.signal,
      )
    } finally {
      running.delete(req.jobId)
    }
  })

  ipcMain.handle(IpcChannels.aiImage, async (e, raw: unknown) => {
    const req = imageSchema.parse(raw) as AiImageRequest
    const controller = new AbortController()
    running.set(req.jobId, controller)
    const send = (channel: string, payload: unknown) => !e.sender.isDestroyed() && e.sender.send(channel, payload)
    try {
      send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'ai.stages.starting', progress: null })
      return await imageWithEngine(
        req.model ?? 'hunyuan3d-2mini',
        req,
        (event) => {
          send(IpcChannels.aiEvent, event)
          if (event.type === 'stage') send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: `ai.stages.${event.stage}`, progress: event.progress })
        },
        controller.signal,
      )
    } finally {
      running.delete(req.jobId)
    }
  })

  // Motion from video: the path comes from the open dialog; only video files that exist are read.
  const poseSchema = z.object({
    jobId: z.string().min(1).max(100),
    video: z.string().min(1).max(4096).regex(/\.(mp4|mov|m4v|avi|mkv|webm)$/i),
    maxSeconds: z.number().min(1).max(120).optional(),
  })
  ipcMain.handle(IpcChannels.aiPose, async (e, raw: unknown) => {
    const req = poseSchema.parse(raw) as AiPoseRequest
    if (!path.isAbsolute(req.video) || !(await fsp.stat(req.video).then((s) => s.isFile(), () => false))) throw new Error('The video file cannot be read')
    const controller = new AbortController()
    running.set(req.jobId, controller)
    const send = (channel: string, payload: unknown) => !e.sender.isDestroyed() && e.sender.send(channel, payload)
    try {
      send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'ai.stages.starting', progress: null })
      return await poseWithEngine(
        'rtmw3d-pose',
        req,
        (event) => {
          if (event.type === 'stage') send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'animation.video.reading', progress: event.progress })
        },
        controller.signal,
      )
    } finally {
      running.delete(req.jobId)
    }
  })

  // Parts with AI (ADR 0045): the mesh travels as GLB, like texturing.
  const partsSchema = z.object({
    jobId: z.string().min(1).max(100),
    mode: z.enum(['segment', 'complete']),
    mesh: z.instanceof(Uint8Array).refine((b) => b.byteLength > 0 && b.byteLength < 512 * 1024 * 1024, 'mesh size'),
    params: z.object({ seed: z.number().int().min(0), octreeResolution: z.number().int().min(256).max(512).optional() }),
  })
  ipcMain.handle(IpcChannels.aiParts, async (e, raw: unknown) => {
    const req = partsSchema.parse(raw) as AiPartsRequest
    const controller = new AbortController()
    running.set(req.jobId, controller)
    const send = (channel: string, payload: unknown) => !e.sender.isDestroyed() && e.sender.send(channel, payload)
    try {
      send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'ai.stages.starting', progress: null })
      return await partsWithEngine(
        'hunyuan3d-part',
        req,
        (event) => {
          if (event.type === 'stage') send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: `ai.stages.${event.stage}`, progress: event.progress })
        },
        controller.signal,
      )
    } finally {
      running.delete(req.jobId)
    }
  })

  // Motion from text (ADR 0045).
  const motionSchema = z.object({
    jobId: z.string().min(1).max(100),
    prompt: z.string().trim().min(1).max(1000),
    seconds: z.number().min(0.5).max(12),
    seed: z.number().int().min(0),
  })
  ipcMain.handle(IpcChannels.aiMotion, async (e, raw: unknown) => {
    const req = motionSchema.parse(raw) as AiMotionRequest
    const controller = new AbortController()
    running.set(req.jobId, controller)
    const send = (channel: string, payload: unknown) => !e.sender.isDestroyed() && e.sender.send(channel, payload)
    try {
      send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'ai.stages.starting', progress: null })
      return await motionWithEngine(
        'hy-motion',
        req,
        (event) => {
          if (event.type === 'stage') send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'animation.textMotion.generating', progress: event.progress })
        },
        controller.signal,
      )
    } finally {
      running.delete(req.jobId)
    }
  })

  ipcMain.handle(IpcChannels.aiTexture, async (e, raw: unknown) => {
    const req = textureSchema.parse(raw) as AiTextureRequest
    const controller = new AbortController()
    running.set(req.jobId, controller)
    const send = (channel: string, payload: unknown) => !e.sender.isDestroyed() && e.sender.send(channel, payload)
    try {
      send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'ai.stages.starting', progress: null })
      if (req.provider) {
        const look = { mesh: req.mesh, ...(req.image ? { image: req.image } : {}), ...(req.prompt ? { prompt: req.prompt } : {}) }
        return await textureRemote(req.provider, look, (progress) => send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: 'ai.stages.cloud', progress }), controller.signal)
      }
      if (!req.image) throw new Error('A reference image is needed to texture locally')
      return await textureWithEngine(
        req.model ?? 'trellis2-texture',
        req,
        (event) => {
          send(IpcChannels.aiEvent, event)
          if (event.type === 'stage') send(IpcChannels.aiProgress, { jobId: req.jobId, stageKey: `ai.stages.${event.stage}`, progress: event.progress })
        },
        controller.signal,
      )
    } finally {
      running.delete(req.jobId)
    }
  })

  // Cloud API keys: the renderer can set or clear them and learn which exist, never read them.
  const providerSchema = z.enum(KEY_IDS)
  ipcMain.handle(IpcChannels.aiKeysStatus, () => keyStatus())
  ipcMain.handle(IpcChannels.aiKeySet, (_e, rawId: unknown, rawKey: unknown) => setKey(providerSchema.parse(rawId), z.string().trim().min(8).max(500).regex(/^[\x21-\x7e]+$/).parse(rawKey)))
  ipcMain.handle(IpcChannels.aiKeyClear, (_e, rawId: unknown) => clearKey(providerSchema.parse(rawId)))

  ipcMain.on(IpcChannels.aiCancel, (_e, rawId: unknown) => {
    running.get(z.string().parse(rawId))?.abort()
  })
}
