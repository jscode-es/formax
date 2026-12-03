'use client'

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MenuItem, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@kivora/nextjs'
import { useFormaxApi } from '@/hooks/use-formax-api'
import { openProject } from '@/lib/project/project-files'
import type { RecentProject } from '@shared/types/formax-api'

/** File › Open recent: loaded from the main process each time the submenu opens. */
export function RecentProjectsMenu({ labelKey }: { labelKey: string }) {
  const { t } = useTranslation()
  const [items, setItems] = useState<RecentProject[] | null>(null)
  const api = useFormaxApi()

  return (
    <MenuSub onOpenChange={(open) => open && void window.formax?.recent.list().then(setItems)}>
      <MenuSubTrigger>{t(labelKey)}</MenuSubTrigger>
      <MenuSubContent className="menu-content">
        {!api || (items && items.length === 0) ? (
          <MenuItem disabled>{t('project.noRecent')}</MenuItem>
        ) : (
          (items ?? []).map((r) => (
            <MenuItem key={r.path} onSelect={() => void openProject(r.path)} title={r.path}>
              {r.name}
            </MenuItem>
          ))
        )}
        {items && items.length > 0 && (
          <>
            <MenuSeparator />
            <MenuItem
              onSelect={() =>
                void window.formax?.recent.clear().then(() => {
                  setItems([])
                })
              }
            >
              {t('project.clearRecent')}
            </MenuItem>
          </>
        )}
      </MenuSubContent>
    </MenuSub>
  )
}
