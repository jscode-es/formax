import { ipcMain } from 'electron'
import { z } from 'zod'
import { IpcChannels } from '../../../shared/ipc/channels'
import { LLM_CHOICES } from '../../../shared/ai/llm-catalog'
import { cancelLlmDownload, ensureLlm, llmChat, llmStatus, removeLlm, setLlmChoice } from '../ai/llm/llm'

const toolCall = z.object({ id: z.string().max(200), type: z.literal('function'), function: z.object({ name: z.string().max(100), arguments: z.string().max(200_000) }) })
const message = z.discriminatedUnion('role', [
  z.object({ role: z.literal('system'), content: z.string().max(200_000) }),
  z.object({
    role: z.literal('user'),
    content: z.union([
      z.string().max(200_000),
      z
        .array(
          z.discriminatedUnion('type', [
            z.object({ type: z.literal('text'), text: z.string().max(200_000) }),
            // Viewport captures for models with vision: inline images only, never a URL to fetch.
            z.object({ type: z.literal('image_url'), image_url: z.object({ url: z.string().max(12_000_000).regex(/^data:image\/(png|jpeg|webp);base64,/) }) }),
          ]),
        )
        .min(1)
        .max(8),
    ]),
  }),
  z.object({ role: z.literal('assistant'), content: z.string().max(200_000).nullable(), tool_calls: z.array(toolCall).max(20).optional() }),
  z.object({ role: z.literal('tool'), content: z.string().max(200_000), tool_call_id: z.string().max(200) }),
])
const chatSchema = z.object({
  messages: z.array(message).min(1).max(100),
  tools: z
    .array(z.object({ type: z.literal('function'), function: z.object({ name: z.string().max(100), description: z.string().max(4000), parameters: z.record(z.string(), z.unknown()) }) }))
    .max(64)
    .optional(),
  maxTokens: z.number().int().min(16).max(4096).optional(),
  temperature: z.number().min(0).max(2).optional(),
})

/** Local language model for the assistant (llama.cpp): status, download with progress, chat. */
export function registerLlmHandlers(): void {
  ipcMain.handle(IpcChannels.llmStatus, () => llmStatus())
  ipcMain.handle(IpcChannels.llmEnsure, (event) => ensureLlm((p) => !event.sender.isDestroyed() && event.sender.send(IpcChannels.llmProgress, p)))
  ipcMain.on(IpcChannels.llmCancel, () => cancelLlmDownload())
  ipcMain.handle(IpcChannels.llmChat, (_e, raw: unknown) => llmChat(chatSchema.parse(raw)))
  ipcMain.handle(IpcChannels.llmRemove, () => removeLlm())
  ipcMain.handle(IpcChannels.llmSelect, (_e, raw: unknown) => setLlmChoice(z.enum(LLM_CHOICES as [string, ...string[]]).parse(raw) as (typeof LLM_CHOICES)[number]))
}
