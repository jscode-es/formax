import { ipcMain } from 'electron'
import { z } from 'zod'
import { IpcChannels } from '../../../shared/ipc/channels'
import { cancelLlmDownload, ensureLlm, llmChat, llmStatus, removeLlm } from '../ai/llm/llm'

const toolCall = z.object({ id: z.string().max(200), type: z.literal('function'), function: z.object({ name: z.string().max(100), arguments: z.string().max(200_000) }) })
const message = z.discriminatedUnion('role', [
  z.object({ role: z.enum(['system', 'user']), content: z.string().max(200_000) }),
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
}
