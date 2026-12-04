'use client'

import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { Menu, MenuContent, MenuDropdown, MenuItem, MenuSeparator, MenuShortcut, MenuTrigger } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { shortcutFor } from '@/lib/keymap/keymap'
import { useSettingsStore } from '@/stores/settings-store'
import { MENUS } from './menu-definition'
import { RecentProjectsMenu } from './RecentProjectsMenu'

/** Application menu bar (Kivora Menu, variant "bar"). */
export function MenuBar() {
  const { t } = useTranslation()
  // Re-render when the user edits shortcuts, so the menus show the keys in use.
  useSettingsStore((s) => s.values.keyOverrides)
  const shortcut = (command: string, fallback?: string) => shortcutFor(command, undefined, fallback)

  return (
    <Menu variant="bar" className="menu-bar">
      {MENUS.map((menu) => (
        <MenuDropdown key={menu.id} value={menu.id}>
          <MenuTrigger className="menu-trigger">{t(menu.labelKey)}</MenuTrigger>
          <MenuContent className="menu-content" align="start" sideOffset={4}>
            {menu.entries.map((entry, i) => (
              <Fragment key={entry.type === 'item' ? entry.command : `${entry.type}-${i}`}>
                {entry.type === 'separator' ? (
                  <MenuSeparator />
                ) : entry.type === 'recent' ? (
                  <RecentProjectsMenu labelKey={entry.labelKey} />
                ) : (
                  <MenuItem onSelect={() => executeCommand(entry.command)}>
                    {t(entry.labelKey)}
                    {shortcut(entry.command, entry.shortcut) && <MenuShortcut>{shortcut(entry.command, entry.shortcut)}</MenuShortcut>}
                  </MenuItem>
                )}
              </Fragment>
            ))}
          </MenuContent>
        </MenuDropdown>
      ))}
    </Menu>
  )
}
