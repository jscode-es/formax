import { net, protocol } from 'electron'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { contentSecurityPolicy } from './security/policy'

export const APP_SCHEME = 'app'

/** Must run before the app is ready. */
export function registerSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ])
}

/** Serves the static Next.js export (`out/`) under app://formax/. */
export function registerAppProtocol(outDir: string): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const { pathname } = new URL(request.url)
    let relative = decodeURIComponent(pathname)
    if (relative.endsWith('/')) relative += 'index.html'
    else if (!path.extname(relative)) relative += '.html'

    const root = path.resolve(outDir)
    const filePath = path.resolve(path.join(root, relative))
    // Inside out/ only ("out-old/…" must not pass a plain prefix test).
    if (filePath !== root && !filePath.startsWith(root + path.sep)) {
      return new Response('Forbidden', { status: 403 })
    }
    const response = await net.fetch(pathToFileURL(filePath).toString())
    if (!filePath.endsWith('.html')) return response
    // The page's Content Security Policy (ADR 0042): only the app's own code, no remote connections.
    const headers = new Headers(response.headers)
    headers.set('Content-Security-Policy', contentSecurityPolicy(false))
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  })
}
