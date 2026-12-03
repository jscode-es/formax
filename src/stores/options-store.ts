import { create } from 'zustand'
import type { OptionValue } from '@/workspaces/options-types'

interface OptionsState {
  /** Overrides keyed by "<workspace>.<field id>"; missing → field default. */
  values: Record<string, OptionValue>
  setValue: (key: string, value: OptionValue) => void
  reset: (prefix: string) => void
}

export const useOptionsStore = create<OptionsState>((set) => ({
  values: {},
  setValue: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
  reset: (prefix) =>
    set((s) => ({ values: Object.fromEntries(Object.entries(s.values).filter(([k]) => !k.startsWith(`${prefix}.`))) })),
}))
