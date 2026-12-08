import i18n from '@/i18n'
import { checkAiHealth } from '@/lib/ai/generate'
import { checkLocalLlm } from '@/lib/ai/local-llm'
import { checkRequiredModels } from '@/lib/ai/required-models'
import { loadConversation } from '@/lib/assistant/conversation-persistence'
import { loadSettings } from '@/lib/settings/persistence'
import { installUiLogging } from '@/lib/logging/logger'
import { loadUiState } from '@/lib/layout/ui-state'
import { useLibraryStore } from '@/stores/library-store'
import { cleanOrphanProjects, startProjectLibrary } from '@/lib/library/project-library'
import { useOptionsStore } from '@/stores/options-store'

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
    id: 'settings',
    labelKey: 'boot.settings',
    run: async () => {
      await loadSettings()
      // Activity log: after the settings, so it starts with the limits the user chose.
      installUiLogging()
    },
  },
  {
    id: 'layout',
    labelKey: 'boot.layout',
    run: () => loadUiState(),
  },
  {
    id: 'conversation',
    labelKey: 'boot.conversation',
    run: () => loadConversation(),
  },
  {
    id: 'library',
    labelKey: 'boot.library',
    // General library, then the open project's own (ADR 0037).
    run: async () => {
      await useLibraryStore.getState().load()
      startProjectLibrary()
      void cleanOrphanProjects().catch((err) => console.error('[library] orphan cleanup failed', err))
    },
  },
  {
    id: 'ai',
    labelKey: 'boot.ai',
    run: async () => {
      // Non-blocking: the server may be off; the status bar shows the result.
      void checkAiHealth()
      // The assistant's local model: downloaded in the background when missing (job queue).
      void checkLocalLlm()
      // Models the CDN marks as required: downloaded on their own when missing or behind.
      void checkRequiredModels()
      let timer: ReturnType<typeof setTimeout> | undefined
      useOptionsStore.subscribe((s, prev) => {
        const keys = ['ai.aiShapeModel']
        if (keys.every((k) => s.values[k] === prev.values[k])) return
        clearTimeout(timer)
        timer = setTimeout(() => void checkAiHealth(), 400)
      })
    },
  },
  {
    id: 'interface',
    labelKey: 'boot.interface',
    run: async () => {
      await document.fonts.ready
    },
  },
]
