import { create } from 'zustand'

export type UnsavedChoice = 'save' | 'discard' | 'cancel'

/** Modals of the Help menu. */
export type HelpDialog = 'docs' | 'shortcuts' | 'logs' | 'about' | 'updates' | 'onboarding' | 'feedback' | 'legal'

export interface ConfirmRequest {
  title: string
  description?: string
  confirmLabel: string
  danger?: boolean
}

export interface PromptRequest {
  title: string
  initialValue?: string
  placeholder?: string
  confirmLabel: string
  /** Longest answer (default 120, enough for names). */
  maxLength?: number
}

interface DialogState {
  confirm: (ConfirmRequest & { resolve: (ok: boolean) => void }) | null
  prompt: (PromptRequest & { resolve: (value: string | null) => void }) | null
  versionsOpen: boolean
  setVersionsOpen: (open: boolean) => void
  modelsOpen: boolean
  settingsOpen: boolean
  /** Section to show when opening (e.g. 'shortcuts'). */
  settingsSection: string | null
  setSettingsOpen: (open: boolean, section?: string | null) => void
  setModelsOpen: (open: boolean) => void
  /** AI › Compare settings (B19.0.3). */
  compareOpen: boolean
  setCompareOpen: (open: boolean) => void
  /** Open Help modal, if any (only one at a time). */
  help: HelpDialog | null
  /** Documentation topic to show when opening the docs (e.g. the active workspace). */
  helpTopic: string | null
  openHelp: (dialog: HelpDialog | null, topic?: string | null) => void
  /** Command palette (Ctrl+Shift+P). */
  paletteOpen: boolean
  /** Text the palette opens with (e.g. AI › Presets lists only the presets). */
  paletteQuery: string
  setPaletteOpen: (open: boolean, query?: string) => void
  askConfirm: (req: ConfirmRequest) => Promise<boolean>
  answerConfirm: (ok: boolean) => void
  askPrompt: (req: PromptRequest) => Promise<string | null>
  answerPrompt: (value: string | null) => void
  unsaved: { projectName: string; resolve: (choice: UnsavedChoice) => void } | null
  /** Asks what to do with unsaved changes. */
  askUnsaved: (projectName: string) => Promise<UnsavedChoice>
  answerUnsaved: (choice: UnsavedChoice) => void
}

export const useDialogStore = create<DialogState>((set, get) => ({
  confirm: null,
  prompt: null,
  versionsOpen: false,
  setVersionsOpen: (versionsOpen) => set({ versionsOpen }),
  modelsOpen: false,
  settingsOpen: false,
  settingsSection: null,
  setSettingsOpen: (settingsOpen, settingsSection = null) => set({ settingsOpen, settingsSection }),
  setModelsOpen: (modelsOpen) => set({ modelsOpen }),
  compareOpen: false,
  setCompareOpen: (compareOpen) => set({ compareOpen }),
  help: null,
  helpTopic: null,
  openHelp: (help, helpTopic = null) => set({ help, helpTopic }),
  paletteOpen: false,
  paletteQuery: '',
  setPaletteOpen: (paletteOpen, paletteQuery = '') => set({ paletteOpen, paletteQuery }),
  askConfirm: (req) =>
    new Promise<boolean>((resolve) => {
      get().confirm?.resolve(false)
      set({ confirm: { ...req, resolve } })
    }),
  answerConfirm: (ok) => {
    get().confirm?.resolve(ok)
    set({ confirm: null })
  },
  askPrompt: (req) =>
    new Promise<string | null>((resolve) => {
      get().prompt?.resolve(null)
      set({ prompt: { ...req, resolve } })
    }),
  answerPrompt: (value) => {
    get().prompt?.resolve(value)
    set({ prompt: null })
  },
  unsaved: null,
  askUnsaved: (projectName) =>
    new Promise<UnsavedChoice>((resolve) => {
      get().unsaved?.resolve('cancel')
      set({ unsaved: { projectName, resolve } })
    }),
  answerUnsaved: (choice) => {
    get().unsaved?.resolve(choice)
    set({ unsaved: null })
  },
}))
