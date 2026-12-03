'use client'

import { PanelBottom, PanelLeft, PanelRight, Sparkles, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { IconButton } from '@/components/ui/IconButton'
import { executeCommand } from '@/lib/commands/app-commands'
import { useLayoutStore, type PanelId } from '@/stores/layout-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { getWorkspace } from '@/workspaces/registry'

const TOGGLES: { panel: PanelId; icon: LucideIcon; labelKey: string; command: string; shortcut: string }[] = [
  { panel: 'assistant', icon: Sparkles, labelKey: 'menu.aiAssistant', command: 'ai.toggleAssistant', shortcut: 'Ctrl+Shift+A' },
  { panel: 'left', icon: PanelLeft, labelKey: 'menu.toggleLeftPanel', command: 'view.toggleLeftPanel', shortcut: 'Ctrl+B' },
  { panel: 'bottom', icon: PanelBottom, labelKey: 'menu.toggleBottomPanel', command: 'view.toggleBottomPanel', shortcut: 'Ctrl+J' },
  { panel: 'right', icon: PanelRight, labelKey: 'menu.toggleRightPanel', command: 'view.toggleRightPanel', shortcut: 'Ctrl+Alt+B' },
]

export function LayoutToggles() {
  const { t } = useTranslation()
  const panels = useLayoutStore((s) => s.panels)
  const hasBottom = Boolean(getWorkspace(useWorkspaceStore((s) => s.active)).bottomPanel)

  return (
    <div className="layout-toggles">
      {TOGGLES.filter((toggle) => toggle.panel !== 'bottom' || hasBottom).map(({ panel, icon, labelKey, command, shortcut }) => (
        <IconButton
          key={panel}
          icon={icon}
          label={t(labelKey)}
          shortcut={shortcut}
          active={panels[panel]}
          onClick={() => executeCommand(command)}
        />
      ))}
    </div>
  )
}
