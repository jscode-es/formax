import { create } from 'zustand'
import type { WorkspaceId } from '@/workspaces/registry'

interface WorkspaceState {
  active: WorkspaceId
  setActive: (id: WorkspaceId) => void
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  active: 'modeling',
  setActive: (active) => set({ active }),
}))
