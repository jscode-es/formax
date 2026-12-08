/**
 * Renderer security policy (ADR 0042), pure so it can be tested without Electron:
 * the Content Security Policy of the app page and the browser permissions the page may use.
 */

/**
 * Content Security Policy of the app page. Scripts and everything else come only from the app
 * itself: no remote code, and the page cannot send data anywhere (connect-src) except through the
 * main process bridge. Kept: inline scripts and styles (the static Next.js export writes them),
 * WebAssembly (booleans, Draco), workers and media from blob: (compute pool, plugin sandbox,
 * textures). In development the Next dev server also needs eval (source maps, fast refresh) and
 * its own HTTP and WebSocket origin.
 */
export function contentSecurityPolicy(dev: boolean, devOrigin = 'http://localhost:3000'): string {
  const ws = devOrigin.replace(/^http/, 'ws')
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", 'blob:', ...(dev ? ["'unsafe-eval'"] : [])],
    'worker-src': ["'self'", 'blob:'],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'media-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'", 'data:'],
    // sentry-ipc: the crash reporter's own channel to the main process (ADR 0029).
    'connect-src': ["'self'", 'data:', 'blob:', 'sentry-ipc:', ...(dev ? [devOrigin, ws] : [])],
    'object-src': ["'none'"],
    'frame-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
  }
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ')
}

/**
 * Browser permissions the app page uses; every other request (camera, microphone, location,
 * USB, serial, MIDI…) is refused without asking.
 */
export const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
  'clipboard-sanitized-write', // Copy (system report, logs)
  'clipboard-read', // paste images and text
  'notifications', // "Model ready" desktop notices
  'fullscreen', // View › Full screen
  'pointerLock', // viewport navigation
])

export const isPermissionAllowed = (permission: string): boolean => ALLOWED_PERMISSIONS.has(permission)

/** Links the app may open in the system browser (never file:, javascript: or custom schemes). */
export function isSafeExternalUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'http:' || protocol === 'mailto:'
  } catch {
    return false
  }
}
