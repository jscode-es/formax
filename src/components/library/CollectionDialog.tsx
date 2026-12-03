'use client'

import { Check, Pipette } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Icon, Input } from '@kivora/nextjs'
import { COLLECTION_COLORS } from '@/library/types'
import { COLLECTION_ICONS, DEFAULT_COLLECTION_ICON, collectionIcon } from './collection-icons'

export interface CollectionFormValues {
  name: string
  color: string
  icon: string
}

interface CollectionDialogProps {
  open: boolean
  mode: 'create' | 'edit'
  initial?: Partial<CollectionFormValues>
  onOpenChange: (open: boolean) => void
  onSubmit: (values: CollectionFormValues) => void
}

function CollectionForm({ mode, initial, onCancel, onSubmit }: Omit<CollectionDialogProps, 'open' | 'onOpenChange'> & { onCancel: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState(initial?.name ?? '')
  const [color, setColor] = useState(initial?.color ?? COLLECTION_COLORS[0])
  const [icon, setIcon] = useState(initial?.icon ?? DEFAULT_COLLECTION_ICON)
  const isCustomColor = !(COLLECTION_COLORS as readonly string[]).includes(color)
  const PreviewIcon = collectionIcon(icon)

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const trimmed = name.trim()
        if (trimmed) onSubmit({ name: trimmed, color, icon })
      }}
    >
      <DialogHeader>
        <DialogTitle>{t(mode === 'create' ? 'library.collections.new' : 'library.collections.edit')}</DialogTitle>
      </DialogHeader>

      <div className="collection-form">
        <div className="collection-preview" style={{ '--folder': color } as React.CSSProperties}>
          <Icon icon={PreviewIcon} size={30} strokeWidth={1.4} />
          <span>{name.trim() || t('library.collections.namePlaceholder')}</span>
        </div>

        <label className="collection-field">
          <span className="option-label">{t('library.collections.name')}</span>
          <Input
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            placeholder={t('library.collections.namePlaceholder')}
            aria-label={t('library.collections.name')}
            autoFocus
            maxLength={60}
          />
        </label>

        <div className="collection-field">
          <span className="option-label">{t('library.collections.color')}</span>
          <div className="swatches" role="radiogroup" aria-label={t('library.collections.color')}>
            {COLLECTION_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={c}
                className={color === c ? 'swatch active' : 'swatch'}
                style={{ background: c }}
                onClick={() => setColor(c)}
              >
                {color === c && <Icon icon={Check} size={12} />}
              </button>
            ))}
            <label
              className={isCustomColor ? 'swatch custom active' : 'swatch custom'}
              style={isCustomColor ? { background: color } : undefined}
              title={t('library.collections.customColor')}
            >
              <Icon icon={isCustomColor ? Check : Pipette} size={12} />
              <input type="color" value={color} aria-label={t('library.collections.customColor')} onChange={(e) => setColor(e.currentTarget.value)} />
            </label>
          </div>
        </div>

        <div className="collection-field">
          <span className="option-label">{t('library.collections.icon')}</span>
          <div className="icon-grid" role="radiogroup" aria-label={t('library.collections.icon')}>
            {Object.entries(COLLECTION_ICONS).map(([key, IconComponent]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={icon === key}
                aria-label={key}
                className={icon === key ? 'icon-choice active' : 'icon-choice'}
                style={icon === key ? ({ '--folder': color } as React.CSSProperties) : undefined}
                onClick={() => setIcon(key)}
              >
                <Icon icon={IconComponent} size={16} strokeWidth={1.6} />
              </button>
            ))}
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!name.trim()}>
          {t(mode === 'create' ? 'common.create' : 'common.save')}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Create / edit a collection: name, colour (palette or custom) and icon. */
export function CollectionDialog({ open, mode, initial, onOpenChange, onSubmit }: CollectionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="collection-dialog wide">
        {/* Mounted only while open, so the form starts from `initial` every time. */}
        {open && (
          <CollectionForm
            mode={mode}
            initial={initial}
            onCancel={() => onOpenChange(false)}
            onSubmit={(values) => {
              onSubmit(values)
              onOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
