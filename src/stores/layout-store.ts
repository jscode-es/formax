import { create } from 'zustand'

export type PanelId = 'left' | 'bottom' | 'right' | 'assistant'

/** What the side bar shows: the active workspace's tools, or the asset library. */
export type SidebarView = 'workspace' | 'library'

export const DEFAULT_PANELS: Record<PanelId, boolean> = { left: true, bottom: true, right: true, assistant: false }

interface LayoutState {
  panels: Record<PanelId, boolean>
  sidebarView: SidebarView
  /** Bumped by "Reset layout" so the resizable groups remount with their default sizes. */
  epoch: number
  togglePanel: (id: PanelId) => void
  setSidebarView: (view: SidebarView) => void
  /** Restores a saved layout (boot). */
  restore: (state: { panels: Record<PanelId, boolean>; sidebarView: SidebarView }) => void
  reset: () => void
}

/** Panel visibility and side-bar view; persisted by lib/layout/ui-state (sizes by the resizable groups). */
export const useLayoutStore = create<LayoutState>((set) => ({
  panels: DEFAULT_PANELS,
  sidebarView: 'workspace',
  epoch: 0,
  togglePanel: (id) => set((s) => ({ panels: { ...s.panels, [id]: !s.panels[id] } })),
  setSidebarView: (sidebarView) => set({ sidebarView }),
  restore: ({ panels, sidebarView }) => set({ panels: { ...DEFAULT_PANELS, ...panels }, sidebarView }),
  reset: () => set((s) => ({ panels: DEFAULT_PANELS, sidebarView: 'workspace', epoch: s.epoch + 1 })),
}))
