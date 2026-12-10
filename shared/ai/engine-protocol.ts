import { z } from 'zod'

/**
 * Protocol between the app (Electron main) and the managed AI engine scripts
 * (resources/ai-engines/*.py). One JSON object per line on stdin/stdout.
 * Binary arrays travel as base64 little-endian float32 ("f32b64").
 *
 *   app → engine:  { "type": "generate", "jobId", ...request }  |  { "type": "cancel", "jobId" }
 *   engine → app:  { "type": "ready" } | GenerationEvent (with jobId)
 *
 * Just before its result, an engine may send { "type": "stats", "jobId", "seconds", "peakVramGb" }:
 * time inside the engine and peak GPU memory of the job (AI › Compare settings, B19.0.3).
 */
export const GENERATION_STAGES = ['preprocess', 'condition', 'structure', 'latent', 'decode', 'mesh', 'texture', 'done'] as const
export type GenerationStage = (typeof GENERATION_STAGES)[number]

const f32b64 = z.string().max(64_000_000)

const stageEvent = z.object({ type: z.literal('stage'), jobId: z.string(), stage: z.enum(GENERATION_STAGES), progress: z.number().min(0).max(1).nullable() })
const pointsEvent = z.object({
  type: z.literal('points'),
  jobId: z.string(),
  /** voxels / gaussians = real geometry from the model; never "visual". */
  source: z.enum(['voxels', 'gaussians', 'surface']),
  positions: f32b64,
  colors: f32b64.optional(),
  resolution: z.number().int().positive().optional(),
})
/** The image a model is built from (role "reference"), e.g. drawn from the prompt in text → 3D. */
const imageEvent = z.object({
  type: z.literal('image'),
  jobId: z.string(),
  role: z.literal('reference'),
  mime: z.enum(['image/png', 'image/jpeg']),
  data: z.string().max(60_000_000),
})
/** Time spent inside the engine on one job and the peak GPU memory PyTorch used (null without CUDA). */
const statsEvent = z.object({ type: z.literal('stats'), jobId: z.string(), seconds: z.number().min(0), peakVramGb: z.number().min(0).nullable() })
const resultEvent = z.object({ type: z.literal('result'), jobId: z.string(), glb: z.string().max(400_000_000) })
const errorEvent = z.object({ type: z.literal('error'), jobId: z.string(), message: z.string().max(4000) })
const readyEvent = z.object({ type: z.literal('ready') })
const logEvent = z.object({ type: z.literal('log'), message: z.string().max(4000) })

export const engineMessageSchema = z.discriminatedUnion('type', [stageEvent, pointsEvent, imageEvent, statsEvent, resultEvent, errorEvent, readyEvent, logEvent])
export type EngineMessage = z.infer<typeof engineMessageSchema>

/** Decoded events forwarded to the renderer (binary as typed arrays). */
export type GenerationEvent =
  | { type: 'stage'; jobId: string; stage: GenerationStage; progress: number | null }
  | { type: 'points'; jobId: string; source: 'voxels' | 'gaussians' | 'surface'; positions: Float32Array; colors?: Float32Array; resolution?: number }
  | { type: 'image'; jobId: string; role: 'reference'; mime: 'image/png' | 'image/jpeg'; data: Uint8Array }
  | { type: 'stats'; jobId: string; seconds: number; peakVramGb: number | null }

/** Parses one stdout line. Returns null for blank / non-JSON lines (library noise), throws on invalid protocol messages. */
export function parseEngineLine(line: string): EngineMessage | null {
  const text = line.trim()
  if (!text.startsWith('{')) return null
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return null
  }
  return engineMessageSchema.parse(json)
}

/** base64 (little-endian float32) → Float32Array. Works in Node (Buffer) and browsers (atob). */
export function decodeF32(b64: string): Float32Array {
  let bytes: Uint8Array
  if (typeof Buffer !== 'undefined') bytes = Uint8Array.from(Buffer.from(b64, 'base64'))
  else bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  if (bytes.byteLength % 4 !== 0) throw new Error('Invalid float32 payload')
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
}

export function decodeBytes(b64: string): Uint8Array {
  return typeof Buffer !== 'undefined' ? new Uint8Array(Buffer.from(b64, 'base64')) : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

/** Converts a validated protocol message into a renderer event (or null if it is not one). */
export function toGenerationEvent(msg: EngineMessage): GenerationEvent | null {
  if (msg.type === 'stage' || msg.type === 'stats') return msg
  if (msg.type === 'image') return { type: 'image', jobId: msg.jobId, role: msg.role, mime: msg.mime, data: decodeBytes(msg.data) }
  if (msg.type === 'points') {
    const positions = decodeF32(msg.positions)
    if (positions.length % 3 !== 0) throw new Error('positions must be xyz triplets')
    const colors = msg.colors ? decodeF32(msg.colors) : undefined
    if (colors && colors.length !== positions.length) throw new Error('colors must match positions')
    return { type: 'points', jobId: msg.jobId, source: msg.source, positions, ...(colors ? { colors } : {}), ...(msg.resolution ? { resolution: msg.resolution } : {}) }
  }
  return null
}
