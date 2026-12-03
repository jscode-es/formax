'use client'

import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { Menu, MenuContent, MenuDropdown, MenuItem, MenuSeparator, MenuShortcut, MenuTrigger } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { MENUS } from './menu-definition'
import { RecentProjectsMenu } from './RecentProjectsMenu'

/** Application menu bar (Kivora Menu, variant "bar"). */
export function MenuBar() {
  const { t } = useTranslation()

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
                    {entry.shortcut && <MenuShortcut>{entry.shortcut}</MenuShortcut>}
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
