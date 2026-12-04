/**
 * Saved interface state (userData/ui-state.json): which panels are open, what the
 * side bar shows and the last workspace. Pure validation, defaults on anything invalid.
 * Panel sizes are kept by the resizable groups themselves (autoSaveId).
 */
import { z } from 'zod'
import { WORKSPACE_IDS } from '@/workspaces/registry'

export const UI_STATE_VERSION = 1

const uiStateSchema = z.object({
  version: z.literal(UI_STATE_VERSION),
  panels: z
    .object({
      left: z.boolean().catch(true),
      bottom: z.boolean().catch(true),
      right: z.boolean().catch(true),
      assistant: z.boolean().catch(false),
    })
    .catch({ left: true, bottom: true, right: true, assistant: false }),
  sidebarView: z.enum(['workspace', 'library']).catch('workspace'),
  workspace: z.enum(WORKSPACE_IDS).catch('ai'),
})

export type UiState = z.infer<typeof uiStateSchema>

export function parseUiState(raw: unknown): UiState | null {
  const parsed = uiStateSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}
