'use client'

import { Check, FlipHorizontal2, Layers, Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Menu, MenuContent, MenuItem, MenuTrigger, Switch, ToggleGroup, ToggleGroupItem } from '@kivora/nextjs'
import { NumberInput } from '@/components/ui/NumberInput'
import { applyModifiers, setModifiers } from '@/core/commands/scene-commands'
import { newId } from '@/core/project/factory'
import type { Modifier, ModifierType } from '@/geometry/modifiers'
import { useDocumentStore } from '@/stores/document-store'

/** Modifier stack of the active mesh object (Modeling › Modifiers). */
export function ModifiersField() {
  const { t } = useTranslation()
  const node = useDocumentStore((s) => {
    const id = s.selection.activeId
    const n = id ? s.history.present.scene.nodes[id] : undefined
    return n?.kind === 'mesh' ? n : undefined
  })

  if (!node) return <p className="option-note">{t('modifiers.selectMesh')}</p>

  const stack = node.modifiers ?? []
  const save = (next: Modifier[], mergeKey?: string) => useDocumentStore.getState().execute(setModifiers(node.id, next, mergeKey))
  const update = (id: string, patch: Partial<Modifier>, mergeKey?: string) =>
    save(stack.map((m) => (m.id === id ? ({ ...m, ...patch } as Modifier) : m)), mergeKey)
  const add = (type: ModifierType) =>
    save([...stack, type === 'mirror' ? { id: newId('mod'), type, enabled: true, axis: 'x' } : { id: newId('mod'), type, enabled: true, levels: 1 }])

  return (
    <div className="modifiers">
      {stack.length === 0 && <p className="option-note">{t('modifiers.empty')}</p>}
      {stack.map((m) => (
        <div key={m.id} className={m.enabled ? 'modifier' : 'modifier disabled'}>
          <div className="modifier-head">
            <Icon icon={m.type === 'mirror' ? FlipHorizontal2 : Layers} size={13} />
            <span>{t(`modifiers.types.${m.type}`)}</span>
            <Switch checked={m.enabled} aria-label={t('modifiers.enabled')} onCheckedChange={(enabled) => update(m.id, { enabled })} />
            <Button
              variant="ghost"
              size="icon"
              className="icon-button"
              aria-label={t('modifiers.remove')}
              onClick={() => save(stack.filter((x) => x.id !== m.id))}
            >
              <Icon icon={Trash2} size={13} />
            </Button>
          </div>
          {m.type === 'mirror' ? (
            <div className="option-row">
              <span className="option-label">{t('modifiers.axis')}</span>
              <ToggleGroup type="single" value={m.axis} onValueChange={(axis) => axis && update(m.id, { axis: axis as 'x' | 'y' | 'z' })}>
                {(['x', 'y', 'z'] as const).map((a) => (
                  <ToggleGroupItem key={a} value={a} size="sm" className={`axis-toggle axis-${a}`}>
                    {a.toUpperCase()}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          ) : (
            <div className="option-row">
              <span className="option-label">{t('modifiers.levels')}</span>
              <NumberInput
                className="option-number"
                value={m.levels}
                min={0}
                max={4}
                step={1}
                ariaLabel={t('modifiers.levels')}
                onCommit={(levels) => update(m.id, { levels: Math.round(levels) }, `modlevels:${m.id}`)}
              />
            </div>
          )}
        </div>
      ))}
      <div className="modifier-actions">
        <Menu>
          <MenuTrigger asChild>
            <Button variant="outline" size="sm" className="option-button">
              <Icon icon={Plus} size={13} />
              {t('modifiers.add')}
            </Button>
          </MenuTrigger>
          <MenuContent align="start" className="menu-content">
            <MenuItem onSelect={() => add('mirror')}>
              <Icon icon={FlipHorizontal2} size={14} />
              {t('modifiers.types.mirror')}
            </MenuItem>
            <MenuItem onSelect={() => add('subdivision')}>
              <Icon icon={Layers} size={14} />
              {t('modifiers.types.subdivision')}
            </MenuItem>
          </MenuContent>
        </Menu>
        {stack.length > 0 && (
          <Button size="sm" className="option-button" onClick={() => useDocumentStore.getState().execute(applyModifiers(node.id))}>
            <Icon icon={Check} size={13} />
            {t('modifiers.apply')}
          </Button>
        )}
      </div>
    </div>
  )
}
