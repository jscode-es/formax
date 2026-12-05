import { app, BrowserWindow } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { IpcChannels } from '../../../shared/ipc/channels'
import type { AgentEvent, AgentId, AgentInfo, AgentRunRequest } from '../../../shared/types/agent'
import { bridgeScript, LONG_TOOL_TIMEOUT_MS, startMcpServer, stopMcpServer } from './mcp-server'
import { resolveCommand, type ResolvedCommand } from './resolve-command'
import { CODEX_TOKEN_VAR, codexArgs, codexLine } from './codex'

/**
 * Runs AI agent CLIs (Claude Code, GitHub Copilot CLI, Codex CLI) against the open scene.
 * Safety: the agent only gets ForMax's MCP tools — shell, file writes and web tools are
 * denied (Codex: read-only sandbox, see codex.ts and ADR 0024) — and runs in an empty
 * temporary folder.
 */
const AGENTS: { id: AgentId; name: string; bin: string; supported: boolean }[] = [
  { id: 'claude', name: 'Claude Code', bin: 'claude', supported: true },
  { id: 'copilot', name: 'GitHub Copilot CLI', bin: 'copilot', supported: true },
  { id: 'codex', name: 'Codex CLI', bin: 'codex', supported: true },
]

export const AGENT_INSTRUCTIONS = [
  'You are operating ForMax, a 3D creation app, ONLY through the "formax" MCP tools.',
  'Start by calling get_scene. Conventions: Y is up, units are metres, rotations are degrees.',
  'Make the smallest set of changes that fulfils the request; reuse existing objects when it makes sense.',
  'For new shapes combine primitives, booleans and modifiers, or build exact geometry with create_mesh.',
  'After editing, call capture_viewport to check the result visually and fix problems; render_views shows a model from every side.',
  'Do not ask questions: if something is ambiguous choose sensible defaults and say which.',
  'Never try to use files, shell commands or the web. Finish with a short summary in the user language.',
].join('\n')

let active: { sessionId: string; child: ChildProcess } | null = null
const resolved = new Map<AgentId, ResolvedCommand | null>()

async function resolveAgent(id: AgentId): Promise<ResolvedCommand | null> {
  if (!resolved.has(id)) resolved.set(id, await resolveCommand(AGENTS.find((a) => a.id === id)!.bin))
  return resolved.get(id)!
}

function versionOf(cmd: ResolvedCommand): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(cmd.command, [...cmd.prefix, '--version'], { windowsHide: true })
    let out = ''
    child.stdout?.on('data', (d: Buffer) => (out += d.toString()))
    child.on('error', () => resolve(null))
    child.on('close', (code) => resolve(code === 0 ? out.trim().split(/\r?\n/)[0]!.slice(0, 60) : null))
    setTimeout(() => child.kill(), 8000)
  })
}

export async function listAgents(): Promise<AgentInfo[]> {
  resolved.clear() // re-detect (the user may have just installed one)
  return Promise.all(
    AGENTS.map(async (a) => {
      const cmd = await resolveAgent(a.id)
      const version = cmd ? await versionOf(cmd) : null
      return { id: a.id, name: a.name, supported: a.supported, available: !!version, version }
    }),
  )
}

function emit(event: AgentEvent): void {
  const win = BrowserWindow.getAllWindows()[0]
  if (win && !win.isDestroyed()) win.webContents.send(IpcChannels.agentEvent, event)
}

function killTree(child: ChildProcess): void {
  if (child.exitCode !== null || !child.pid) return
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
  else child.kill('SIGTERM')
}

/** Claude Code stream-json → events. */
function claudeLine(sessionId: string, line: string, onResult: (ok: boolean, text?: string) => void): void {
  let msg: Record<string, unknown>
  try {
    msg = JSON.parse(line) as Record<string, unknown>
  } catch {
    return
  }
  if (msg.type === 'assistant') {
    const content = ((msg.message as { content?: unknown[] } | undefined)?.content ?? []) as { type: string; text?: string; name?: string }[]
    for (const c of content) {
      if (c.type === 'text' && c.text) emit({ sessionId, kind: 'text', text: c.text })
      if (c.type === 'tool_use' && c.name) emit({ sessionId, kind: 'tool', name: c.name.replace(/^mcp__formax__/, '') })
    }
  } else if (msg.type === 'result') {
    onResult(msg.is_error !== true && msg.subtype === 'success', typeof msg.result === 'string' ? msg.result : undefined)
  }
}

export async function runAgent(req: AgentRunRequest): Promise<void> {
  if (active) throw new Error('An agent session is already running')
  const info = AGENTS.find((a) => a.id === req.agent)
  if (!info?.supported) throw new Error(`${info?.name ?? req.agent} is not supported yet`)
  const cmd = await resolveAgent(req.agent)
  if (!cmd) throw new Error(`${info.name} is not installed (command "${info.bin}" not found)`)

  const { pipePath, token } = await startMcpServer()
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'formax-agent-'))
  const server = { command: process.execPath, args: [bridgeScript(), pipePath], env: { ELECTRON_RUN_AS_NODE: '1', FORMAX_MCP_TOKEN: token } }
  const prompt = req.context ? `${req.context}\n\n${req.prompt}` : req.prompt

  let args: string[]
  if (req.agent === 'claude') {
    const cfg = path.join(dir, 'mcp.json')
    await fsp.writeFile(cfg, JSON.stringify({ mcpServers: { formax: { type: 'stdio', ...server } } }))
    args = [
      '-p', prompt,
      '--output-format', 'stream-json', '--verbose',
      '--mcp-config', cfg, '--strict-mcp-config',
      '--allowedTools', 'mcp__formax',
      '--disallowedTools', 'Bash,Edit,Write,MultiEdit,NotebookEdit,Read,Glob,Grep,WebFetch,WebSearch,Task',
      '--append-system-prompt', AGENT_INSTRUCTIONS,
      ...(req.model ? ['--model', req.model] : []),
      ...(req.effort ? ['--effort', req.effort] : []),
    ]
  } else if (req.agent === 'codex') {
    // No system-prompt flag either; the token travels in the environment (env_vars), not in argv.
    args = codexArgs({
      dir,
      bridge: { command: server.command, args: server.args },
      prompt: `${AGENT_INSTRUCTIONS}\n\n${prompt}`,
      ...(req.model ? { model: req.model } : {}),
      ...(req.effort ? { effort: req.effort } : {}),
    })
  } else {
    const cfg = path.join(dir, 'copilot-mcp.json')
    await fsp.writeFile(cfg, JSON.stringify({ mcpServers: { formax: { type: 'local', ...server, tools: ['*'] } } }))
    // Copilot CLI has no system-prompt flag: instructions go first in the prompt.
    args = ['-p', `${AGENT_INSTRUCTIONS}\n\n${prompt}`, '-s', '--additional-mcp-config', `@${cfg}`, '--allow-tool', 'formax', '--deny-tool', 'shell', '--deny-tool', 'write']
    if (req.model) args.push(`--model=${req.model}`)
    if (req.effort) args.push(`--effort=${req.effort}`)
  }

  const child = spawn(cmd.command, [...cmd.prefix, ...args], {
    cwd: dir, // empty folder: nothing for an agent to read or touch
    // MCP_TOOL_TIMEOUT: Claude Code waits as long as ForMax does for AI tools (generation takes minutes).
    env: { ...process.env, NO_COLOR: '1', MCP_TOOL_TIMEOUT: String(LONG_TOOL_TIMEOUT_MS), ...(req.agent === 'codex' ? { [CODEX_TOKEN_VAR]: token } : {}) },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  active = { sessionId: req.sessionId, child }
  let finished = false
  let stderrTail = ''
  const finish = (event: AgentEvent) => {
    if (finished) return
    finished = true
    emit(event)
  }

  const out = readline.createInterface({ input: child.stdout!, crlfDelay: Infinity })
  out.on('line', (line) => {
    if (!line.trim()) return
    if (req.agent === 'claude') claudeLine(req.sessionId, line, (ok, text) => finish({ sessionId: req.sessionId, kind: 'done', ok, ...(text ? { text } : {}) }))
    else if (req.agent === 'codex') {
      const r = codexLine(req.sessionId, line)
      r.events.forEach(emit)
      if (r.end) finish(r.end.ok ? { sessionId: req.sessionId, kind: 'done', ok: true } : { sessionId: req.sessionId, kind: 'error', message: r.end.message ?? 'Codex failed' })
    } else emit({ sessionId: req.sessionId, kind: 'text', text: line })
  })
  child.stderr?.on('data', (d: Buffer) => (stderrTail = (stderrTail + d.toString()).slice(-2000)))
  child.on('error', (err) => finish({ sessionId: req.sessionId, kind: 'error', message: err.message }))
  child.on('close', (code) => {
    active = null
    stopMcpServer()
    void fsp.rm(dir, { recursive: true, force: true })
    if (code === 0) finish({ sessionId: req.sessionId, kind: 'done', ok: true })
    else finish({ sessionId: req.sessionId, kind: 'error', message: stderrTail.trim().split(/\r?\n/).slice(-3).join(' ') || `${info.name} exited with code ${code}` })
  })
}

export function cancelAgent(sessionId: string): void {
  if (active?.sessionId === sessionId) killTree(active.child)
}

app.on('before-quit', () => active && killTree(active.child))
