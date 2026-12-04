'use client'

import { useTranslation } from 'react-i18next'
import { NumberInput } from '@/components/ui/NumberInput'
import { setBoneLength } from '@/core/commands/rig-commands'
import { useDocumentStore } from '@/stores/document-store'

/** Selected bone: name and length (Rigging › Bone). Rotate it with the pose tool to pose. */
export function BoneField() {
  const { t } = useTranslation()
  const node = useDocumentStore((s) => {
    const id = s.selection.activeId
    const n = id ? s.history.present.scene.nodes[id] : undefined
    return n?.kind === 'bone' ? n : undefined
  })
  if (!node) return <p className="option-note">{t('rig.selectBone')}</p>
  return (
    <div className="options-fields">
      <p className="option-note">{node.name}</p>
      <div className="option-row">
        <span className="option-label">{t('rig.length')}</span>
        <NumberInput value={node.length} min={0.001} step={0.01} unit="m" ariaLabel={t('rig.length')} onCommit={(v) => useDocumentStore.getState().execute(setBoneLength(node.id, v, `bone:${node.id}`))} />
      </div>
      <p className="option-note">{t('rig.poseHint')}</p>
    </div>
  )
}
