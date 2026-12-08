'use client'

import { ImageOff, Sparkles, Wand2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon } from '@kivora/nextjs'
import { aiReferenceOf } from '@/core/commands/scene-commands'
import { textureOutOfDate } from '@/core/project/scene-ops'
import { executeCommand } from '@/lib/commands/app-commands'
import { useDocumentStore } from '@/stores/document-store'
import { useEditStore } from '@/stores/edit-store'
import { useSculptStore } from '@/stores/sculpt-store'

/**
 * Shown over the viewport when the active object's texture was made for an earlier version of its
 * mesh (remeshed, sculpted, edited, unwrapped again): transfer it, paint it again with AI in the
 * same style, or keep it (ADR 0035). Hidden while sculpting or editing.
 */
export function TextureSyncBanner() {
  const { t } = useTranslation()
  const info = useDocumentStore((s) => {
    const id = s.selection.activeId
    const scene = s.history.present.scene
    if (!id || !textureOutOfDate(scene, id)) return null
    return `${scene.nodes[id]!.name}\u0000${aiReferenceOf(scene, id) ? '1' : ''}`
  })
  const editing = useEditStore((s) => s.active)
  const sculpting = useSculptStore((s) => s.binding !== null)
  if (!info || editing || sculpting) return null
  const [name, ai] = info.split('\u0000')
  return (
    <div className="texture-sync" role="status">
      <span className="texture-sync-text">
        <Icon icon={ImageOff} size={14} />
        {t('textureSync.outOfDate', { name })}
      </span>
      <div className="texture-sync-actions">
        <Button size="sm" variant="default" onClick={() => executeCommand('texture.transfer')} title={t('textureSync.transferHint')}>
          <Icon icon={Wand2} size={12} /> {t('textureSync.transfer')}
        </Button>
        {ai && (
          <Button size="sm" variant="outline" onClick={() => executeCommand('texture.regenerate')} title={t('textureSync.regenerateHint')}>
            <Icon icon={Sparkles} size={12} /> {t('textureSync.regenerate')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => executeCommand('texture.keep')} title={t('textureSync.keepHint')}>
          <Icon icon={X} size={12} /> {t('textureSync.keep')}
        </Button>
      </div>
    </div>
  )
}
