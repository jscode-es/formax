import { app, BrowserWindow, ipcMain } from 'electron'
import { randomBytes } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { IpcChannels } from '../../../shared/ipc/channels'
import type { AgentToolRequest, AgentToolResponse } from '../../../shared/types/agent'
import { handleMcpMessage } from './mcp-protocol'

/**
 * ForMax MCP server (Model Context Protocol, JSON-RPC 2.0 over newline-delimited JSON).
 * Listens on a random local pipe / unix socket — never a network port — and only while an
 * agent session runs. Every connection must first send the session token.
 * Tool calls are executed by the renderer (document lives there) and answered back.
 */
const TOOL_TIMEOUT_MS = 5 * 60 * 1000
/** AI generation and texturing run for minutes (queue + download-free inference on the user's GPU). */
const LONG_TOOLS = new Set(['generate_model', 'texture_model'])
export const LONG_TOOL_TIMEOUT_MS = 30 * 60 * 1000

interface Session {
  server: net.Server
  pipePath: string
  token: string
}

let session: Session | null = null
const pending = new Map<string, (res: AgentToolResponse) => void>()
let seq = 0

ipcMain.on(IpcChannels.agentToolResult, (_e, res: AgentToolResponse) => {
  pending.get(res.requestId)?.(res)
  pending.delete(res.requestId)
})

/** Asks the renderer to list or run a tool. */
function askRenderer(req: Omit<AgentToolRequest, 'requestId'>, timeoutMs = TOOL_TIMEOUT_MS): Promise<AgentToolResponse> {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win || win.isDestroyed()) return Promise.resolve({ requestId: '', error: 'ForMax window is not available' })
  const requestId = `t${++seq}`
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(requestId)
      resolve({ requestId, error: 'Tool timed out' })
    }, timeoutMs)
    pending.set(requestId, (res) => {
      clearTimeout(timer)
      resolve(res)
    })
    win.webContents.send(IpcChannels.agentToolCall, { ...req, requestId } satisfies AgentToolRequest)
  })
}

type Json = Record<string, unknown>

const deps = {
  version: app.getVersion(),
  listTools: async () => {
    const res = await askRenderer({ kind: 'list' })
    return res.error ? { error: res.error } : { tools: res.tools ?? [] }
  },
  callTool: async (name: string, args: unknown) => {
    const res = await askRenderer({ kind: 'call', name, args }, LONG_TOOLS.has(name) ? LONG_TOOL_TIMEOUT_MS : TOOL_TIMEOUT_MS)
    return res.error ? { error: res.error } : { result: res.result }
  },
}

function serve(socket: net.Socket, token: string): void {
  let authed = false
  const rl = readline.createInterface({ input: socket, crlfDelay: Infinity })
  const send = (obj: Json) => socket.writable && socket.write(`${JSON.stringify(obj)}\n`)
  rl.on('line', (line) => {
    if (!line.trim()) return
    let msg: Json
    try {
      msg = JSON.parse(line) as Json
    } catch {
      return
    }
    if (!authed) {
      if (msg.token === token) authed = true
      else socket.destroy()
      return
    }
    void handleMcpMessage(msg, deps).then((out) => out && send(out))
  })
  socket.on('error', () => socket.destroy())
}

/** Starts the server for an agent session (idempotent) and returns how a CLI reaches it. */
export async function startMcpServer(): Promise<{ pipePath: string; token: string }> {
  if (session) return { pipePath: session.pipePath, token: session.token }
  const name = `formax-mcp-${randomBytes(6).toString('hex')}`
  const pipePath = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), `${name}.sock`)
  const token = randomBytes(24).toString('hex')
  const server = net.createServer((socket) => serve(socket, token))
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(pipePath, () => resolve())
  })
  if (process.platform !== 'win32') await fsp.chmod(pipePath, 0o600).catch(() => undefined)
  session = { server, pipePath, token }
  return { pipePath, token }
}

export function stopMcpServer(): void {
  if (!session) return
  session.server.close()
  if (process.platform !== 'win32') void fsp.rm(session.pipePath, { force: true })
  session = null
}

/** The bridge script that CLIs launch (shipped in resources/agent-bridge). */
export function bridgeScript(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'resources', 'agent-bridge', 'formax-mcp-bridge.cjs')
    : path.join(app.getAppPath(), 'resources', 'agent-bridge', 'formax-mcp-bridge.cjs')
}

app.on('before-quit', stopMcpServer)
