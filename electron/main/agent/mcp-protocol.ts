/**
 * Minimal MCP server logic (JSON-RPC 2.0): initialize, ping, tools/list, tools/call.
 * Pure (no Electron / sockets) so it can be tested; transport lives in mcp-server.ts.
 */
export const MCP_PROTOCOL_VERSION = '2025-06-18'

export interface McpDeps {
  version: string
  listTools: () => Promise<{ tools?: unknown[]; error?: string }>
  callTool: (name: string, args: unknown) => Promise<{ result?: unknown; error?: string }>
}

type Json = Record<string, unknown>

export async function handleMcpMessage(msg: Json, deps: McpDeps): Promise<Json | null> {
  const id = msg.id as string | number | undefined
  const method = String(msg.method ?? '')
  if (id === undefined || id === null) return null // notification (e.g. notifications/initialized)
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id, result })
  const error = (code: number, message: string) => ({ jsonrpc: '2.0', id, error: { code, message } })

  switch (method) {
    case 'initialize': {
      const params = (msg.params ?? {}) as Json
      return reply({
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'formax', version: deps.version },
        instructions: 'Tools that edit the scene open in ForMax. Call get_scene first. Y up, metres, degrees.',
      })
    }
    case 'ping':
      return reply({})
    case 'tools/list': {
      const res = await deps.listTools()
      return res.error ? error(-32603, res.error) : reply({ tools: res.tools ?? [] })
    }
    case 'tools/call': {
      const params = (msg.params ?? {}) as Json
      if (typeof params.name !== 'string') return error(-32602, 'Missing tool name')
      const res = await deps.callTool(params.name, params.arguments ?? {})
      return res.error ? reply({ content: [{ type: 'text', text: res.error }], isError: true }) : reply(res.result)
    }
    default:
      return error(-32601, `Method not found: ${method}`)
  }
}
