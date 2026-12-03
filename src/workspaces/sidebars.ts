import { aiSidebar } from './ai/sidebar'
import { animationSidebar } from './animation/sidebar'
import { design2dSidebar } from './design-2d/sidebar'
import { exportSidebar } from './export/sidebar'
import { modelingSidebar } from './modeling/sidebar'
import { paintMaterialsSidebar } from './paint-materials/sidebar'
import { print3dSidebar } from './print-3d/sidebar'
import type { WorkspaceId } from './registry'
import { renderSidebar } from './render/sidebar'
import { retopologySidebar } from './retopology/sidebar'
import { riggingSidebar } from './rigging/sidebar'
import { sculptSidebar } from './sculpt/sidebar'
import type { SidebarDefinition } from './types'
import { uvTexturesSidebar } from './uv-textures/sidebar'

/** Side bar content for every activity-bar entry. */
export const SIDEBARS: Record<WorkspaceId, SidebarDefinition> = {
  ai: aiSidebar,
  modeling: modelingSidebar,
  sculpt: sculptSidebar,
  'design-2d': design2dSidebar,
  retopology: retopologySidebar,
  'uv-textures': uvTexturesSidebar,
  'paint-materials': paintMaterialsSidebar,
  rigging: riggingSidebar,
  animation: animationSidebar,
  render: renderSidebar,
  'print-3d': print3dSidebar,
  export: exportSidebar,
}
