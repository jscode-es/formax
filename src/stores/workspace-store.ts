import { create } from 'zustand'
import { getWorkspace, type WorkspaceId } from '@/workspaces/registry'

interface WorkspaceState {
  active: WorkspaceId
  /** Last workspace that shows the 3D viewport, to go back to when 3D content is added from Design 2D. */
  lastViewport: WorkspaceId
  setActive: (id: WorkspaceId) => void
  /** If the active workspace covers the 3D viewport, goes back to the last one that shows it. */
  revealViewport: () => void
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  active: 'modeling',
  lastViewport: 'modeling',
  setActive: (active) =>
    set((s) => (s.active === active ? s : { active, lastViewport: getWorkspace(s.active).coversViewport ? s.lastViewport : s.active })),
  revealViewport: () => {
    const { active, lastViewport, setActive } = get()
    if (getWorkspace(active).coversViewport) setActive(lastViewport)
  },
}))
