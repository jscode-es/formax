import type { LucideIcon } from 'lucide-react'
import {
  Box, Brush, Clapperboard, Download, Grid3x3, Hammer, Layers, Palette,
  PersonStanding, Printer, Sparkles, Sun,
} from 'lucide-react'

export const WORKSPACE_IDS = [
  'ai', 'modeling', 'sculpt', 'design-2d', 'retopology', 'uv-textures',
  'paint-materials', 'rigging', 'animation', 'render', 'print-3d', 'export',
] as const

export type WorkspaceId = (typeof WORKSPACE_IDS)[number]

export interface WorkspaceDefinition {
  id: WorkspaceId
  icon: LucideIcon
  /** Bottom panel shown only in this workspace (e.g. the animation timeline). */
  bottomPanel?: 'timeline'
  /** Second editor next to the 3D viewport (e.g. the UV editor). */
  sidePanel?: 'uvEditor'
  /** The workspace's own editor covers the 3D viewport (Design 2D): 3D content added there is not visible. */
  coversViewport?: boolean
}

export const WORKSPACES: readonly WorkspaceDefinition[] = [
  { id: 'ai', icon: Sparkles },
  { id: 'modeling', icon: Box },
  { id: 'sculpt', icon: Hammer },
  { id: 'design-2d', icon: Palette, coversViewport: true },
  { id: 'retopology', icon: Grid3x3 },
  { id: 'uv-textures', icon: Layers, sidePanel: 'uvEditor' },
  { id: 'paint-materials', icon: Brush },
  { id: 'rigging', icon: PersonStanding },
  { id: 'animation', icon: Clapperboard, bottomPanel: 'timeline' },
  { id: 'render', icon: Sun },
  { id: 'print-3d', icon: Printer },
  { id: 'export', icon: Download },
]

export function getWorkspace(id: WorkspaceId): WorkspaceDefinition {
  return WORKSPACES.find((w) => w.id === id) ?? WORKSPACES[0]!
}
