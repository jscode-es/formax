import { describe, expect, it } from 'vitest'
import { contentSecurityPolicy, isPermissionAllowed, isSafeExternalUrl } from '../../../electron/main/security/policy'

const directive = (csp: string, name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? ''

describe('renderer security policy', () => {
  it('loads code only from the app and blocks remote connections when packaged', () => {
    const csp = contentSecurityPolicy(false)
    expect(directive(csp, 'default-src')).toBe("default-src 'self'")
    expect(directive(csp, 'script-src')).not.toContain('http')
    expect(directive(csp, 'script-src')).not.toContain("'unsafe-eval'")
    expect(directive(csp, 'script-src')).toContain("'wasm-unsafe-eval'")
    expect(directive(csp, 'connect-src')).not.toMatch(/https?:|ws:/)
    expect(directive(csp, 'object-src')).toBe("object-src 'none'")
    expect(directive(csp, 'frame-src')).toBe("frame-src 'none'")
  })

  it('lets the dev server reload and connect in development only', () => {
    const csp = contentSecurityPolicy(true, 'http://localhost:3000')
    expect(directive(csp, 'script-src')).toContain("'unsafe-eval'")
    expect(directive(csp, 'connect-src')).toContain('http://localhost:3000')
    expect(directive(csp, 'connect-src')).toContain('ws://localhost:3000')
  })

  it('grants only the browser permissions the app uses', () => {
    expect(isPermissionAllowed('clipboard-sanitized-write')).toBe(true)
    expect(isPermissionAllowed('notifications')).toBe(true)
    for (const p of ['media', 'geolocation', 'midi', 'hid', 'serial', 'usb', 'openExternal']) expect(isPermissionAllowed(p)).toBe(false)
  })

  it('opens only web and mail links outside the app', () => {
    expect(isSafeExternalUrl('https://formax3d.app')).toBe(true)
    expect(isSafeExternalUrl('mailto:a@b.c')).toBe(true)
    for (const u of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'ms-settings:', 'smb://host/share', 'not a url']) expect(isSafeExternalUrl(u)).toBe(false)
  })
})
