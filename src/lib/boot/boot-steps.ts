import i18n from '@/i18n'
import { useLibraryStore } from '@/stores/library-store'

export interface BootStep {
  id: string
  /** i18n key shown on the splash screen while the step runs. */
  labelKey: string
  run: () => Promise<void>
}

/**
 * Startup sequence shown on the splash screen.
 * Add new steps here (load settings, plugins, AI models, recent projects…).
 */
export const BOOT_STEPS: BootStep[] = [
  {
    id: 'i18n',
    labelKey: 'boot.i18n',
    run: async () => {
      if (!i18n.isInitialized) {
        await new Promise<void>((resolve) => i18n.on('initialized', () => resolve()))
      }
    },
  },
  {
    id: 'desktop',
    labelKey: 'boot.desktop',
    run: async () => {
      // In a plain browser (next dev without Electron) the bridge is not available.
      await window.formax?.app.getInfo()
    },
  },
  {
    id: 'library',
    labelKey: 'boot.library',
    run: () => useLibraryStore.getState().load(),
  },
  {
    id: 'interface',
    labelKey: 'boot.interface',
    run: async () => {
      await document.fonts.ready
    },
  },
]
