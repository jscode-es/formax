/**
 * Colors for canvas/WebGL drawers, which cannot use CSS variables directly.
 * Follows `data-theme` on <html> (see lib/settings/theme); the accent is read from
 * the `--accent` CSS variable so the user's accent choice applies too.
 */
/** Fired on window when the theme or the accent changes (lib/settings/theme). */
export const THEME_EVENT = 'formax:themechange'

export interface CanvasPalette {
  light: boolean
  /** 3D viewport and UV editor background. */
  viewportBg: string
  gridMajor: string
  gridMinor: string
  panel: string
  outside: string
  ruler: string
  border: string
  text: string
  /** UV editor: the 0–1 tile and its grid, island edges. */
  tile: string
  tileGrid: string
  edge: string
  key: string
  keyCurrent: string
  accent: string
}

const DARK: Omit<CanvasPalette, 'accent'> = {
  light: false,
  viewportBg: '#18191d',
  gridMajor: '#3a3d46',
  gridMinor: '#24262b',
  panel: '#16171b',
  outside: '#121317',
  ruler: '#131418',
  border: '#26282e',
  text: '#7d808c',
  tile: '#20222a',
  tileGrid: '#2a2c33',
  edge: 'rgba(200, 203, 220, 0.55)',
  key: '#e0b34d',
  keyCurrent: '#ffffff',
}

const LIGHT: Omit<CanvasPalette, 'accent'> = {
  light: true,
  viewportBg: '#c9ccd3',
  gridMajor: '#9ea2ad',
  gridMinor: '#b5b8c1',
  panel: '#f4f5f7',
  outside: '#e2e3e8',
  ruler: '#eceef2',
  border: '#d6d8de',
  text: '#6b6f7c',
  tile: '#f4f5f8',
  tileGrid: '#d8dae1',
  edge: 'rgba(40, 42, 54, 0.6)',
  key: '#b07d10',
  keyCurrent: '#1c1d22',
}

export function canvasPalette(): CanvasPalette {
  const root = typeof document === 'undefined' ? null : document.documentElement
  const base = root?.dataset.theme === 'light' ? LIGHT : DARK
  const accent = (root && getComputedStyle(root).getPropertyValue('--accent').trim()) || '#8b8fff'
  return { ...base, accent }
}

/** CSS color with alpha (accepts #rrggbb). */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return hex
  const n = parseInt(m[1]!, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}
