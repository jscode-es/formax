/**
 * ForMax MCP bridge. AI agent CLIs (Claude Code, Copilot CLI…) start this as a stdio MCP
 * server; it only relays bytes between stdio and the running ForMax app's local pipe.
 * Runs with ForMax's own executable in Node mode (ELECTRON_RUN_AS_NODE=1): no Node install needed.
 *
 *   formax-mcp-bridge.cjs <pipe path>      env: FORMAX_MCP_TOKEN
 */
'use strict'
const net = require('node:net')

const pipePath = process.argv[2]
const token = process.env.FORMAX_MCP_TOKEN
if (!pipePath || !token) {
  process.stderr.write('formax-mcp-bridge: missing pipe path or token\n')
  process.exit(2)
}

const socket = net.connect(pipePath, () => {
  socket.write(JSON.stringify({ token }) + '\n')
  process.stdin.pipe(socket)
})
socket.pipe(process.stdout)
socket.on('error', (err) => {
  process.stderr.write(`formax-mcp-bridge: cannot reach ForMax (${err.message}). Is the app open?\n`)
  process.exit(1)
})
socket.on('close', () => process.exit(0))
process.stdin.on('end', () => socket.end())
