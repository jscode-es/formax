'use client'

import { useTranslation } from 'react-i18next'
import { Slider } from '@kivora/nextjs'
import { NumberInput } from '@/components/ui/NumberInput'
import { updateCamera, updateLight } from '@/core/commands/scene-commands'
import { useDocumentStore } from '@/stores/document-store'

/** Settings of the selected light or camera (Render › Selected light / camera). */
export function LightCameraField() {
  const { t } = useTranslation()
  const node = useDocumentStore((s) => {
    const id = s.selection.activeId
    const n = id ? s.history.present.scene.nodes[id] : undefined
    return n?.kind === 'light' || n?.kind === 'camera' ? n : undefined
  })
  if (!node) return <p className="option-note">{t('render.selectLightCamera')}</p>
  const run = useDocumentStore.getState().execute

  if (node.kind === 'camera') {
    return (
      <div className="options-fields">
        <p className="option-note">{t('render.cameraNote', { name: node.name })}</p>
        <div className="option-row">
          <span className="option-label">{t('render.fov')}</span>
          <NumberInput value={node.fov} min={5} max={150} step={1} unit="°" ariaLabel={t('render.fov')} onCommit={(v) => run(updateCamera(node.id, { fov: v }, `camera:${node.id}`))} />
        </div>
      </div>
    )
  }
  return (
    <div className="options-fields">
      <p className="option-note">{t(`render.lights.${node.lightType}`)}</p>
      <label className="option-row">
        <span className="option-label">{t('render.lightColor')}</span>
        <span className="option-color">
          <span className="option-color-hex">{node.color.toUpperCase()}</span>
          <input type="color" value={node.color} aria-label={t('render.lightColor')} onChange={(e) => run(updateLight(node.id, { color: e.currentTarget.value }, `light:${node.id}:color`))} />
        </span>
      </label>
      <div className="option-stack">
        <div className="option-row compact">
          <span className="option-label">{t('render.intensity')}</span>
          <span className="option-value">{node.intensity.toFixed(1)}</span>
        </div>
        <Slider
          value={[node.intensity]}
          min={0}
          max={node.lightType === 'directional' ? 20 : 400}
          step={node.lightType === 'directional' ? 0.1 : 1}
          aria-label={t('render.intensity')}
          onValueChange={(v) => run(updateLight(node.id, { intensity: v[0] ?? 0 }, `light:${node.id}:intensity`))}
        />
      </div>
    </div>
  )
}
