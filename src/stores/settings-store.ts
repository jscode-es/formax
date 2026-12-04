import { create } from 'zustand'
import { DEFAULT_SETTINGS, type SettingKey, type Settings } from '@/lib/settings/schema'

/** App settings (see src/lib/settings). Persisted by src/lib/settings/persistence.ts. */
interface SettingsState {
  values: Settings
  loaded: boolean
  set: <K extends SettingKey>(key: K, value: Settings[K]) => void
  replace: (values: Settings) => void
}

export const useSettingsStore = create<SettingsState>((set) => ({
  values: DEFAULT_SETTINGS,
  loaded: false,
  set: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
  replace: (values) => set({ values, loaded: true }),
}))

export const setting = <K extends SettingKey>(key: K): Settings[K] => useSettingsStore.getState().values[key]
