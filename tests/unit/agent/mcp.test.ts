import { spawn } from 'node:child_process'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { handleMcpMessage } from '../../../electron/main/agent/mcp-protocol'
import { parseCmdShim } from '../../../electron/main/agent/resolve-command'

const deps = {
  version: '1.0.0',
  listTools: async () => ({ tools: [{ name: 'get_scene', description: 'x', inputSchema: { type: 'object' } }] }),
  callTool: async (name: string) => (name === 'get_scene' ? { result: { content: [{ type: 'text', text: '{}' }] } } : { error: `unknown ${name}` }),
}

describe('MCP protocol', () => {
  it('initializes, lists and calls tools', async () => {
    const init = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, deps)
    expect(init).toMatchObject({ id: 1, result: { protocolVersion: '2025-03-26', serverInfo: { name: 'formax' }, capabilities: { tools: {} } } })
    expect(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, deps)).toBeNull()
    expect(await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, deps)).toMatchObject({ result: { tools: [{ name: 'get_scene' }] } })
    expect(await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_scene', arguments: {} } }, deps)).toMatchObject({ result: { content: [{ type: 'text' }] } })
  })

  it('reports tool errors as isError results and unknown methods as JSON-RPC errors', async () => {
    expect(await handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope' } }, deps)).toMatchObject({ result: { isError: true } })
    expect(await handleMcpMessage({ jsonrpc: '2.0', id: 5, method: 'resources/list' }, deps)).toMatchObject({ error: { code: -32601 } })
  })
})

describe('npm .cmd shim parsing (Windows)', () => {
  const shim = `@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n`
  it('finds the script target, not the optional bundled node', () => {
    expect(parseCmdShim(shim, 'C:\\npm')).toEqual({ kind: 'script', target: path.join('C:\\npm', 'node_modules\\@anthropic-ai\\claude-code\\cli.js') })
  })
  it('finds native executables', () => {
    expect(parseCmdShim('"%~dp0\\node_modules\\@openai\\codex\\bin\\codex.exe" %*', 'C:\\npm')?.kind).toBe('exe')
    expect(parseCmdShim('echo hello', 'C:\\npm')).toBeNull()
  })
})

describe('MCP stdio bridge', () => {
  const bridge = path.resolve(__dirname, '../../../resources/agent-bridge/formax-mcp-bridge.cjs')
  // Same naming as the app (electron/main/agent/mcp-server.ts): Windows has no Unix sockets in
  // the temp folder (listen fails with EACCES), it uses named pipes.
  const sock = () => {
    const name = `formax-test-${process.pid}-${Math.random().toString(36).slice(2)}`
    return process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), `${name}.sock`)
  }

  function server(pipe: string, token: string) {
    const received: string[] = []
    const srv = net.createServer((s) => {
      let buf = ''
      s.on('data', (d) => {
        buf += d.toString()
        const lines = buf.split('\n')
        buf = lines.pop()!
        for (const l of lines) {
          received.push(l)
          if (received.length === 1 && JSON.parse(l).token !== token) s.destroy()
          else if (received.length > 1) s.write(`echo:${l}\n`)
        }
      })
    })
    return new Promise<{ srv: net.Server; received: string[] }>((r) => srv.listen(pipe, () => r({ srv, received })))
  }

  it('authenticates with the token and relays stdio both ways', async () => {
    const pipe = sock()
    const { srv, received } = await server(pipe, 'secret')
    const child = spawn(process.execPath, [bridge, pipe], { env: { ...process.env, FORMAX_MCP_TOKEN: 'secret' } })
    const out = await new Promise<string>((resolve) => {
      let data = ''
      child.stdout.on('data', (d) => {
        data += d.toString()
        if (data.includes('\n')) resolve(data)
      })
      child.stdin.write('{"jsonrpc":"2.0","id":1,"method":"ping"}\n')
    })
    child.kill()
    srv.close()
    expect(received[0]).toBe('{"token":"secret"}')
    expect(out.trim()).toBe('echo:{"jsonrpc":"2.0","id":1,"method":"ping"}')
  })

  it('exits with an error when the app is not running', async () => {
    const child = spawn(process.execPath, [bridge, sock()], { env: { ...process.env, FORMAX_MCP_TOKEN: 'x' } })
    const code = await new Promise<number | null>((r) => child.on('close', r))
    expect(code).toBe(1)
  })
})
