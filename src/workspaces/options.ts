import { aiOptions } from './ai/options'
import { animationOptions } from './animation/options'
import { design2dOptions } from './design-2d/options'
import { exportOptions } from './export/options'
import { modelingOptions } from './modeling/options'
import type { OptionsDefinition } from './options-types'
import { paintMaterialsOptions } from './paint-materials/options'
import { print3dOptions } from './print-3d/options'
import type { WorkspaceId } from './registry'
import { renderOptions } from './render/options'
import { retopologyOptions } from './retopology/options'
import { riggingOptions } from './rigging/options'
import { sculptOptions } from './sculpt/options'
import { uvTexturesOptions } from './uv-textures/options'

/** Right-hand options panel content for every workspace. */
export const OPTIONS: Record<WorkspaceId, OptionsDefinition> = {
  ai: aiOptions,
  modeling: modelingOptions,
  sculpt: sculptOptions,
  'design-2d': design2dOptions,
  retopology: retopologyOptions,
  'uv-textures': uvTexturesOptions,
  'paint-materials': paintMaterialsOptions,
  rigging: riggingOptions,
  animation: animationOptions,
  render: renderOptions,
  'print-3d': print3dOptions,
  export: exportOptions,
}
