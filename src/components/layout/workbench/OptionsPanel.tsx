'use client'

import { FolderOpen, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger, Button, Empty, EmptyDescription, Icon, Input,
  InputGroup, InputGroupAddon, InputGroupButton, ScrollArea,
} from '@kivora/nextjs'
import { AssetPreview } from '@/components/library/AssetCard'
import { OptionControl } from '@/components/options/OptionControl'
import { IconButton } from '@/components/ui/IconButton'
import { executeCommand } from '@/lib/commands/app-commands'
import { useAiStore } from '@/stores/ai-store'
import { useLayoutStore } from '@/stores/layout-store'
import { useLibraryStore } from '@/stores/library-store'
import { useOptionsStore } from '@/stores/options-store'
import { useDocumentStore } from '@/stores/document-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { OPTIONS } from '@/workspaces/options'
import { isFieldShown } from '@/workspaces/options-visibility'
import { PanelHeader } from './PanelHeader'

/** Details of the asset selected in the library. */
function LibraryDetails() {
  const { t } = useTranslation()
  const asset = useLibraryStore((s) => s.assets.find((a) => a.id === s.selectedId))

  if (!asset) {
    return (
      <Empty size="sm" className="panel-empty">
        <EmptyDescription>{t('library.selectToPreview')}</EmptyDescription>
      </Empty>
    )
  }
  return (
    <div className="library-details">
      <AssetPreview asset={asset} />
      <Button size="sm" className="option-button" onClick={() => executeCommand(`library.open:${asset.id}`)}>
        <Icon icon={FolderOpen} size={14} />
        {t(asset.kind === 'material' ? 'library.actions.applyMaterial' : 'library.actions.open')}
      </Button>
    </div>
  )
}

/** Options of the active workspace (src/workspaces/<id>/options.ts), filtered by the search box. */
function WorkspaceOptions({ query }: { query: string }) {
  const { t } = useTranslation()
  const active = useWorkspaceStore((s) => s.active)
  const studio = useAiStore((s) => s.studio)
  // AI: the "3D model" and "Image" tabs each have their own settings.
  const sections = useMemo(() => OPTIONS[active].sections.filter((s) => !s.studio || (active === 'ai' && s.studio === studio)), [active, studio])
  const values = useOptionsStore((s) => s.values)
  const q = query.trim().toLowerCase()

  const visible = useMemo(() => {
    const all = sections.flatMap((s) => s.fields)
    return sections
      .map((section) => {
        // Fields that only apply to another choice (e.g. one AI model's settings) are hidden.
        const shown = section.fields.filter((f) => isFieldShown(f, all, values, active))
        return {
          ...section,
          fields: q
            ? shown.filter((f) => t(`options.fields.${f.id}`).toLowerCase().includes(q) || t(`options.sections.${section.id}`).toLowerCase().includes(q))
            : shown,
        }
      })
      .filter((s) => s.fields.length > 0)
  }, [sections, values, active, q, t])

  if (visible.length === 0) {
    return (
      <Empty size="sm" className="panel-empty">
        <EmptyDescription>{t('options.noMatches')}</EmptyDescription>
      </Empty>
    )
  }

  // When searching, every matching section is expanded.
  const open = q ? visible.map((s) => s.id) : sections.filter((s) => !s.collapsed).map((s) => s.id)

  return (
    <Accordion key={`${active}-${active === 'ai' ? studio : ''}-${q ? 'search' : 'all'}`} type="multiple" defaultValue={open} className="options-sections">
      {visible.map((section) => (
        <AccordionItem key={section.id} value={section.id} className="sidebar-section">
          <AccordionTrigger className="sidebar-section-title">{t(`options.sections.${section.id}`)}</AccordionTrigger>
          <AccordionContent>
            <div className="options-fields">
              {section.fields.map((field) => (
                <OptionControl key={field.id} field={field} storeKey={`${active}.${field.id}`} />
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}

/** Right-hand options panel. Follows the activity bar: workspace options, or asset details in the library. */
export function OptionsPanel() {
  const { t } = useTranslation()
  const active = useWorkspaceStore((s) => s.active)
  const view = useLayoutStore((s) => s.sidebarView)
  const activeName = useDocumentStore((s) => {
    const id = s.selection.activeId
    return id ? (s.history.present.scene.nodes[id]?.name ?? null) : null
  })
  const reset = useOptionsStore((s) => s.reset)
  const [query, setQuery] = useState('')

  if (view === 'library') {
    return (
      <aside className="options-panel">
        <PanelHeader title={t('library.details')} />
        <ScrollArea className="panel-body">
          <LibraryDetails />
        </ScrollArea>
      </aside>
    )
  }

  return (
    <aside className="options-panel">
      <PanelHeader
        title={t('panels.options')}
        actions={<IconButton icon={RotateCcw} label={t('options.reset')} onClick={() => reset(active)} />}
      />

      <div className="options-top">
        <p className="options-context">
          <Icon icon={SlidersHorizontal} size={12} />
          <span>{t(`workspaces.${active}`)}</span>
          <span className="options-context-sep">·</span>
          <span>{t('options.activeObject')}</span>
          <strong>{activeName ?? t('options.noActiveObject')}</strong>
        </p>
        <InputGroup size="sm" className="library-search">
          <InputGroupAddon side="left">
            <Icon icon={Search} size={13} />
          </InputGroupAddon>
          <Input
            size="sm"
            value={query}
            placeholder={t('options.searchPlaceholder')}
            aria-label={t('options.searchPlaceholder')}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
          {query && (
            <InputGroupButton side="right" aria-label={t('library.clear')} onClick={() => setQuery('')}>
              <Icon icon={X} size={12} />
            </InputGroupButton>
          )}
        </InputGroup>
      </div>

      <ScrollArea className="panel-body">
        <WorkspaceOptions key={active} query={query} />
      </ScrollArea>
    </aside>
  )
}
