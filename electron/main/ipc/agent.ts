import { ipcMain } from 'electron'
import { z } from 'zod'
import { IpcChannels } from '../../../shared/ipc/channels'
import { cancelAgent, listAgents, runAgent } from '../agent/runner'

const runSchema = z.object({
  sessionId: z.string().min(1).max(100),
  agent: z.enum(['claude', 'copilot', 'codex']),
  prompt: z.string().min(1).max(8000),
  context: z.string().max(8000).optional(),
  // Passed as a CLI argument: letters, digits and . _ - : [ ] only, never starting with "-".
  model: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,79}$/).optional(),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
})

/** AI agent CLIs driving the scene through the ForMax MCP server. */
export function registerAgentHandlers(): void {
  ipcMain.handle(IpcChannels.agentList, () => listAgents())
  ipcMain.handle(IpcChannels.agentRun, (_e, raw: unknown) => runAgent(runSchema.parse(raw)))
  ipcMain.on(IpcChannels.agentCancel, (_e, raw: unknown) => cancelAgent(z.string().parse(raw)))
}
