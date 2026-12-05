'use client'

import { ArrowDownUp, FolderPlus, Grid2x2, Grid3x3, PackagePlus, Search, Upload, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Button, Empty, EmptyDescription, EmptyTitle, Icon, Input, InputGroup, InputGroupAddon, InputGroupButton,
  Menu, MenuCheckboxItem, MenuContent, MenuTrigger, ScrollArea, ToggleGroup, ToggleGroupItem,
} from '@kivora/nextjs'
import { PanelHeader } from '@/components/layout/workbench/PanelHeader'
import { IconButton } from '@/components/ui/IconButton'
import { executeCommand } from '@/lib/commands/app-commands'
import type { LibraryOriginFilter, LibrarySort } from '@/library/types'
import { filterAssets, useLibraryStore } from '@/stores/library-store'
import { AssetCard } from './AssetCard'
import { CollectionCard } from './CollectionCard'
import { CollectionDialog } from './CollectionDialog'
import { LibraryBreadcrumb } from './LibraryBreadcrumb'

const ORIGINS: LibraryOriginFilter[] = ['all', 'ai', 'modeled', 'imported', 'material']
const SORTS: LibrarySort[] = ['recent', 'name', 'triangles']

/** Asset library: every model created, imported or generated, with search, filters and preview. */
export function LibraryPanel() {
  const { t } = useTranslation()
  const { assets, collections, currentId, query, origin, sort, size, setQuery, setOrigin, setSort, toggleSize, createCollection } =
    useLibraryStore()
  const [creating, setCreating] = useState(false)
  const searching = query.trim().length > 0

  // Searching looks across every collection; browsing shows the open folder only.
  const visible = useMemo(
    () => filterAssets(searching ? assets : assets.filter((a) => a.collectionId === currentId), query, origin, sort),
    [assets, currentId, searching, query, origin, sort],
  )
  const folders = useMemo(
    () => (searching ? [] : collections.filter((c) => c.parentId === currentId).sort((a, b) => a.name.localeCompare(b.name))),
    [collections, currentId, searching],
  )

  return (
    <aside className="side-bar library">
      <PanelHeader
        title={t('library.title')}
        actions={
          <>
            <IconButton icon={PackagePlus} label={t('library.addSelection')} onClick={() => executeCommand('library.addSelection')} />
            <IconButton icon={FolderPlus} label={t('library.collections.new')} onClick={() => setCreating(true)} />
            <IconButton icon={Upload} label={t('library.import')} onClick={() => executeCommand('io.import')} />
            <IconButton
              icon={size === 'sm' ? Grid2x2 : Grid3x3}
              label={t(size === 'sm' ? 'library.largeThumbs' : 'library.smallThumbs')}
              onClick={toggleSize}
            />
          </>
        }
      />

      <div className="library-controls">
        <InputGroup size="sm" className="library-search">
          <InputGroupAddon side="left">
            <Icon icon={Search} size={13} />
          </InputGroupAddon>
          <Input
            size="sm"
            value={query}
            placeholder={t('library.searchPlaceholder')}
            aria-label={t('library.searchPlaceholder')}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
          {query && (
            <InputGroupButton side="right" aria-label={t('library.clear')} onClick={() => setQuery('')}>
              <Icon icon={X} size={12} />
            </InputGroupButton>
          )}
        </InputGroup>

        <div className="library-filters">
          <ToggleGroup
            type="single"
            value={origin}
            onValueChange={(v) => {
              if (v) setOrigin(v as LibraryOriginFilter)
            }}
            className="library-origins"
          >
            {ORIGINS.map((o) => (
              <ToggleGroupItem key={o} value={o} size="sm" className="library-chip">
                {t(o === 'all' ? 'library.all' : `library.origins.${o}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" size="icon" className="icon-button" aria-label={t('library.sort')}>
                <Icon icon={ArrowDownUp} size={14} />
              </Button>
            </MenuTrigger>
            <MenuContent align="end" sideOffset={4} className="menu-content">
              {SORTS.map((s) => (
                <MenuCheckboxItem key={s} checked={sort === s} onCheckedChange={() => setSort(s)}>
                  {t(`library.sorts.${s}`)}
                </MenuCheckboxItem>
              ))}
            </MenuContent>
          </Menu>
        </div>
      </div>

      {!searching && <LibraryBreadcrumb />}

      <ScrollArea className="panel-body">
        {folders.length > 0 && (
          <div className={`library-grid folders ${size}`}>
            {folders.map((c) => (
              <CollectionCard key={c.id} collection={c} />
            ))}
          </div>
        )}
        {visible.length > 0 ? (
          <div className={`library-grid ${size}`}>
            {visible.map((a) => (
              <AssetCard key={a.id} asset={a} showPath={searching} />
            ))}
          </div>
        ) : folders.length > 0 ? null : (
          <Empty size="sm" className="panel-empty">
            <EmptyTitle>
              {t(searching ? 'library.noResults' : currentId ? 'library.collections.emptyTitle' : 'library.emptyTitle')}
            </EmptyTitle>
            <EmptyDescription>
              {t(searching ? 'library.noResultsHint' : currentId ? 'library.collections.emptyHint' : 'library.emptyHint')}
            </EmptyDescription>
          </Empty>
        )}
      </ScrollArea>

      <div className="library-footer">
        {folders.length > 0 && `${t('library.collections.count', { count: folders.length })} · `}
        {t('library.count', { count: visible.length })}
      </div>

      <CollectionDialog
        open={creating}
        mode="create"
        onOpenChange={setCreating}
        onSubmit={(values) => createCollection(values, currentId)}
      />
    </aside>
  )
}
