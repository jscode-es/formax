import { create } from 'zustand'
import type { PluginManifest, PluginPackage } from '@shared/types/plugin'

/** What the UI shows about each plugin (B17.1). The running hosts live in lib/plugins. */
export interface PluginInfo {
  manifest: PluginManifest
  source: 'builtin' | 'user'
  trust: PluginPackage['trust']
  keyId?: string
  state: 'running' | 'disabled' | 'error'
  error?: string
  /** Commands the plugin registered (ids inside the plugin). */
  commands: string[]
}

interface PluginState {
  plugins: PluginInfo[]
  /** Folders that could not be read (bad manifest, missing script…). */
  errors: { folder: string; error: string }[]
  set: (plugins: PluginInfo[], errors: { folder: string; error: string }[]) => void
}

export const usePluginStore = create<PluginState>((set) => ({
  plugins: [],
  errors: [],
  set: (plugins, errors) => set({ plugins, errors }),
}))
