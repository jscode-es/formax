import { create } from 'zustand'

export type PanelId = 'left' | 'bottom' | 'right' | 'assistant'

/** What the side bar shows: the active workspace's tools, or the asset library. */
export type SidebarView = 'workspace' | 'library'

interface LayoutState {
  panels: Record<PanelId, boolean>
  sidebarView: SidebarView
  togglePanel: (id: PanelId) => void
  setSidebarView: (view: SidebarView) => void
}

export const useLayoutStore = create<LayoutState>((set) => ({
  panels: { left: true, bottom: true, right: true, assistant: false },
  sidebarView: 'workspace',
  togglePanel: (id) => set((s) => ({ panels: { ...s.panels, [id]: !s.panels[id] } })),
  setSidebarView: (sidebarView) => set({ sidebarView }),
}))
