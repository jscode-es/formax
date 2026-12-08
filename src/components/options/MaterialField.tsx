'use client'

import { ImageUp, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Slider } from '@kivora/nextjs'
import { NumberInput } from '@/components/ui/NumberInput'
import { updateMaterial } from '@/core/commands/scene-commands'
import type { PbrMaterial, TextureAsset, TextureSlot } from '@/core/project/types'
import { loadMaterialMap, MAP_SLOTS, removeMaterialMap } from '@/lib/materials/material-maps'
import { useDocumentStore } from '@/stores/document-store'

const fmt = (n: number) => n.toFixed(2)

/** Small preview of a texture asset (object URL freed on unmount / change). */
function MapThumb({ asset }: { asset: TextureAsset }) {
  // Created, set and freed in the same effect: with React's dev double-run of effects, a URL made
  // in useMemo was revoked by the first cleanup and the image broke.
  const img = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([asset.data.slice()], { type: asset.mime }))
    if (img.current) img.current.src = u
    return () => URL.revokeObjectURL(u)
  }, [asset])
  // Local object URL of document bytes: next/image optimisation does not apply.
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={img} className="material-map-thumb" alt="" />
}

/** PBR material of the active mesh (Paint & materials › Material): values and texture maps. */
export function MaterialField() {
  const { t } = useTranslation()
  const node = useDocumentStore((s) => {
    const id = s.selection.activeId
    const n = id ? s.history.present.scene.nodes[id] : undefined
    return n?.kind === 'mesh' ? n : undefined
  })
  const material = useDocumentStore((s) => (node ? s.history.present.scene.materials[node.materialId] : undefined))
  const textures = useDocumentStore((s) => s.history.present.scene.textures)
  const sharedWith = useDocumentStore((s) =>
    node ? Object.values(s.history.present.scene.nodes).filter((n) => n.kind === 'mesh' && n.id !== node.id && n.materialId === node.materialId).length : 0,
  )

  if (!node || !material) return <p className="option-note">{t('material.selectMesh')}</p>

  const set = (patch: Partial<Omit<PbrMaterial, 'id'>>, field: string) =>
    useDocumentStore.getState().execute(updateMaterial(material.id, patch, `material:${material.id}:${field}`))

  const slider = (field: 'metallic' | 'roughness', mapped: boolean) => (
    <div className="option-stack">
      <div className="option-row compact">
        <span className="option-label">{t(`material.${field}`)}</span>
        <span className="option-value">{mapped ? `× ${fmt(material[field])}` : fmt(material[field])}</span>
      </div>
      <Slider value={[material[field]]} min={0} max={1} step={0.01} aria-label={t(`material.${field}`)} onValueChange={(v) => set({ [field]: v[0] ?? 0 }, field)} />
    </div>
  )

  const color = (field: 'baseColor' | 'emissive') => (
    <label className="option-row">
      <span className="option-label">{t(`material.${field}`)}</span>
      <span className="option-color">
        <span className="option-color-hex">{material[field].toUpperCase()}</span>
        <input type="color" value={material[field]} aria-label={t(`material.${field}`)} onChange={(e) => set({ [field]: e.currentTarget.value }, field)} />
      </span>
    </label>
  )

  const mapped = (slot: TextureSlot) => !!material.maps[slot]

  return (
    <div className="options-fields">
      <p className="option-note">
        {material.name}
        {sharedWith > 0 ? ` · ${t('material.shared', { count: sharedWith })}` : ''}
      </p>
      {color('baseColor')}
      {slider('metallic', mapped('metallic'))}
      {slider('roughness', mapped('roughness'))}
      {color('emissive')}
      <div className="option-row">
        <span className="option-label">{t('material.emissiveIntensity')}</span>
        <NumberInput
          value={material.emissiveIntensity}
          min={0}
          step={0.1}
          ariaLabel={t('material.emissiveIntensity')}
          onCommit={(v) => set({ emissiveIntensity: v }, 'emissiveIntensity')}
        />
      </div>

      <span className="option-label material-maps-title">{t('material.maps')}</span>
      <ul className="material-maps">
        {MAP_SLOTS.map((slot) => {
          const asset = material.maps[slot] ? textures[material.maps[slot]!] : undefined
          return (
            <li key={slot} className={asset ? 'material-map has-map' : 'material-map'}>
              {asset ? <MapThumb asset={asset} /> : <span className="material-map-thumb empty" />}
              <span className="material-map-name">
                <strong>{t(`material.slots.${slot}`)}</strong>
                <small>{asset ? asset.name : t('material.noMap')}</small>
              </span>
              <Button variant="ghost" size="sm" className="icon-button" aria-label={t('material.loadMap', { slot: t(`material.slots.${slot}`) })} onClick={() => void loadMaterialMap(node.id, slot)}>
                <Icon icon={ImageUp} size={13} />
              </Button>
              {asset && (
                <Button variant="ghost" size="sm" className="icon-button" aria-label={t('material.removeMap')} onClick={() => removeMaterialMap(material.id, slot)}>
                  <Icon icon={X} size={13} />
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
