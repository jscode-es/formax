import { create } from 'zustand'
import type { WorkspaceId } from '@/workspaces/registry'

interface ToolState {
  /** Active tool per workspace, so switching workspaces keeps each one's tool. */
  active: Partial<Record<WorkspaceId, string>>
  setTool: (workspace: WorkspaceId, toolId: string) => void
}

export const useToolStore = create<ToolState>((set) => ({
  active: { modeling: 'select', sculpt: 'draw', 'design-2d': 'select', 'paint-materials': 'brush' },
  setTool: (workspace, toolId) => set((s) => ({ active: { ...s.active, [workspace]: toolId } })),
}))
