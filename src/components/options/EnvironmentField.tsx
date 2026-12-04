'use client'

import { useTranslation } from 'react-i18next'
import { Button } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { useDocumentStore } from '@/stores/document-store'

/** Render › Environment: which map lights the scene (the built-in studio or a loaded panorama). */
export function EnvironmentField() {
  const { t } = useTranslation()
  const name = useDocumentStore((s) => {
    const sc = s.history.present.scene
    return sc.environmentMap ? (sc.textures[sc.environmentMap]?.name ?? null) : null
  })
  return (
    <div className="options-fields">
      <p className="option-note">{name ? t('render.hdriCurrent', { name }) : t('render.hdriStudio')}</p>
      <div className="option-row">
        <Button size="sm" variant="outline" onClick={() => executeCommand('render.loadHdri')}>
          {t('render.loadHdri')}
        </Button>
        {name && (
          <Button size="sm" variant="ghost" onClick={() => executeCommand('render.clearHdri')}>
            {t('render.clearHdri')}
          </Button>
        )}
      </div>
    </div>
  )
}
