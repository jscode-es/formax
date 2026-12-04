/**
 * Interface theme (Settings › Appearance): dark, light or follow the OS.
 * Sets `data-theme` on <html> (globals.css swaps the tokens), keeps the resolved value
 * in a small store for React (Kivora, toasts) and fires `formax:themechange` so canvas
 * drawers (viewport, UV editor, timeline) can repaint with their palette.
 */
import { create } from 'zustand'
import { THEME_EVENT } from '@/engine/theme/palette'

export type ThemePreference = 'dark' | 'light' | 'system'
export type ResolvedTheme = 'dark' | 'light'

export { THEME_EVENT }

export const useThemeStore = create<{ resolved: ResolvedTheme }>(() => ({ resolved: 'dark' }))

let preference: ThemePreference = 'dark'
let media: MediaQueryList | null = null

const resolve = (): ResolvedTheme =>
  preference === 'system' ? (media?.matches ? 'light' : 'dark') : preference

function apply(): void {
  const resolved = resolve()
  const root = document.documentElement
  if (root.dataset.theme === resolved && useThemeStore.getState().resolved === resolved) return
  root.dataset.theme = resolved
  root.style.colorScheme = resolved
  useThemeStore.setState({ resolved })
  window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: resolved }))
}

export function applyTheme(pref: ThemePreference): void {
  preference = pref
  if (!media && typeof window.matchMedia === 'function') {
    media = window.matchMedia('(prefers-color-scheme: light)')
    media.addEventListener('change', () => preference === 'system' && apply())
  }
  apply()
}
