'use client'

import { useTranslation } from 'react-i18next'
import { NumberInput } from '@/components/ui/NumberInput'
import { setPointSize } from '@/core/commands/scene-commands'
import { useDocumentStore } from '@/stores/document-store'

/** Active point cloud object: point count and display size (Modeling › Point cloud). */
export function PointCloudField() {
  const { t } = useTranslation()
  const node = useDocumentStore((s) => {
    const id = s.selection.activeId
    const n = id ? s.history.present.scene.nodes[id] : undefined
    return n?.kind === 'points' ? n : undefined
  })
  const cloud = useDocumentStore((s) => (node ? s.history.present.scene.pointClouds[node.pointsId] : undefined))

  if (!node) return <p className="option-note">{t('pointCloud.selectCloud')}</p>
  const count = (cloud?.positions.length ?? 0) / 3

  return (
    <div className="options-fields">
      <p className="option-note">
        {t('pointCloud.count', { count })}
        {cloud?.colors ? ` · ${t('pointCloud.withColors')}` : ''}
        {cloud?.normals ? ` · ${t('pointCloud.withNormals')}` : ''}
      </p>
      <div className="option-row">
        <span className="option-label">{t('pointCloud.size')}</span>
        <NumberInput
          value={node.pointSize}
          min={1}
          max={20}
          step={0.5}
          unit="px"
          ariaLabel={t('pointCloud.size')}
          onCommit={(v) => useDocumentStore.getState().execute(setPointSize(node.id, v, `pointSize:${node.id}`))}
        />
      </div>
    </div>
  )
}
