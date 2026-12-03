import { execFile } from 'node:child_process'
import { promises as fsp } from 'node:fs'
import path from 'node:path'

/**
 * Finds how to start a CLI without a shell (no command-line injection, no quoting issues).
 * On Windows, npm installs `.cmd` shims: we read the shim and run its target directly
 * (`node <script>` or the bundled `.exe`).
 */
export interface ResolvedCommand {
  command: string
  /** Arguments that go before the user's ones (e.g. the script for node). */
  prefix: string[]
}

const run = (cmd: string, args: string[]) =>
  new Promise<string | null>((resolve) => execFile(cmd, args, { timeout: 5000, windowsHide: true }, (err, out) => resolve(err ? null : out)))

/** Target of an npm `.cmd` shim: a script for node, or an executable (exported for tests). */
export function parseCmdShim(content: string, shimDir: string): { kind: 'script' | 'exe'; target: string } | null {
  // npm/cmd-shim: "%dp0%\node_modules\pkg\bin\cli.js" %*   or   "%~dp0\…\cli.exe" %*
  const re = /"%~?dp0%?\\([^"]+?\.(js|cjs|mjs|exe))"/gi
  for (const m of content.matchAll(re)) {
    if (/^node\.exe$/i.test(m[1]!)) continue // the optional bundled node, not the target
    return { kind: m[2]!.toLowerCase() === 'exe' ? 'exe' : 'script', target: path.join(shimDir, m[1]!) }
  }
  return null
}

const exists = (p: string) => fsp.access(p).then(() => true, () => false)

export async function resolveCommand(bin: string): Promise<ResolvedCommand | null> {
  if (process.platform !== 'win32') {
    const found = await run('which', [bin])
    return found?.trim() ? { command: found.trim().split('\n')[0]!, prefix: [] } : null
  }
  const out = await run('where.exe', [bin])
  const candidates = (out ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
  const exe = candidates.find((c) => c.toLowerCase().endsWith('.exe'))
  if (exe) return { command: exe, prefix: [] }
  for (const shim of candidates.filter((c) => /\.(cmd|bat)$/i.test(c))) {
    const content = await fsp.readFile(shim, 'utf8').catch(() => '')
    const parsed = parseCmdShim(content, path.dirname(shim))
    if (!parsed) continue
    if (parsed.kind === 'exe') return { command: parsed.target, prefix: [] }
    // npm may bundle node next to the shim; otherwise use node from PATH.
    const local = path.join(path.dirname(shim), 'node.exe')
    return { command: (await exists(local)) ? local : 'node', prefix: [parsed.target] }
  }
  return null
}
