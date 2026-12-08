'use client'

import { ArrowDownUp, FolderPlus, Grid2x2, Grid3x3, PackagePlus, PackageOpen, Search, Trash2, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Button, Empty, EmptyDescription, EmptyTitle, Icon, Input, InputGroup, InputGroupAddon, InputGroupButton,
  Menu, MenuCheckboxItem, MenuContent, MenuTrigger, ScrollArea, Tabs, TabsList, TabsTrigger, ToggleGroup, ToggleGroupItem,
} from '@kivora/nextjs'
import { PanelHeader } from '@/components/layout/workbench/PanelHeader'
import { IconButton } from '@/components/ui/IconButton'
import { executeCommand } from '@/lib/commands/app-commands'
import { startProjectLibrary } from '@/lib/library/project-library'
import type { LibraryOriginFilter, LibraryScope, LibrarySort } from '@/library/types'
import { assetsInView, filterAssets, scopeOf, useLibraryStore } from '@/stores/library-store'
import { AssetCard } from './AssetCard'
import { CollectionCard } from './CollectionCard'
import { CollectionDialog } from './CollectionDialog'
import { LibraryBreadcrumb } from './LibraryBreadcrumb'

const ORIGINS: LibraryOriginFilter[] = ['all', 'ai', 'modeled', 'imported', 'material']
const SORTS: LibrarySort[] = ['recent', 'name', 'triangles']

/** Asset library: every model created, imported or generated, with search, filters and preview. */
export function LibraryPanel() {
  const { t } = useTranslation()
  const { assets, collections, currentId, query, origin, sort, size, setQuery, setOrigin, setSort, toggleSize, createCollection, selectedIds, select, view, setView } =
    useLibraryStore()
  const [creating, setCreating] = useState(false)
  const loaded = useLibraryStore((s) => s.loaded)
  const projectId = useLibraryStore((s) => s.projectId)
  // Normally done at start-up; again here if the store was reloaded (development hot reload).
  useEffect(() => {
    if (!loaded) void useLibraryStore.getState().load()
    else if (!projectId) startProjectLibrary()
  }, [loaded, projectId])
  const searching = query.trim().length > 0

  // Searching looks across every collection; browsing shows the open folder only. The project
  // tab also lists the shared materials (from the general library) under "Materials".
  const visible = useMemo(() => {
    const inView = assetsInView(assets, view, origin)
    const browsing = inView.filter((a) => a.collectionId === currentId || scopeOf(a) !== view)
    return filterAssets(searching ? inView : browsing, query, origin, sort)
  }, [assets, view, currentId, searching, query, origin, sort])
  const order = useMemo(() => visible.map((a) => a.id), [visible])
  const picked = selectedIds.length

  /** Keyboard on the asset grid: Supr deletes, Enter adds to the scene, Ctrl+A selects all, Esc clears. */
  const onGridKey = (e: React.KeyboardEvent) => {
    const ctrl = e.ctrlKey || e.metaKey
    if ((e.key === 'Delete' || e.key === 'Backspace') && picked) executeCommand('library.deleteSelected')
    else if (e.key === 'Enter' && picked) executeCommand('library.openSelected')
    else if (ctrl && e.key.toLowerCase() === 'a') useLibraryStore.setState({ selectedIds: order, selectedId: order[0] ?? null })
    else if (e.key === 'Escape' && picked) select(null)
    else return
    // Handled here: the global shortcuts (Supr deletes scene objects…) must not run too.
    e.preventDefault()
    e.stopPropagation()
  }

  const folders = useMemo(
    () => (searching ? [] : collections.filter((c) => scopeOf(c) === view && c.parentId === currentId).sort((a, b) => a.name.localeCompare(b.name))),
    [collections, view, currentId, searching],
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
        {/* Each project has its own library; General is shared by all of them (ADR 0037). */}
        <Tabs value={view} onValueChange={(v) => setView(v as LibraryScope)}>
          <TabsList fullWidth size="sm">
            <TabsTrigger value="project" size="sm" title={t('library.scope.projectHint')}>
              {t('library.scope.project')}
            </TabsTrigger>
            <TabsTrigger value="general" size="sm" title={t('library.scope.generalHint')}>
              {t('library.scope.general')}
            </TabsTrigger>
          </TabsList>
        </Tabs>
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
          <div className={`library-grid ${size}`} onKeyDown={onGridKey}>
            {visible.map((a) => (
              <AssetCard key={a.id} asset={a} showPath={searching} order={order} />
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

      {picked > 1 && (
        <div className="library-selection-bar">
          <span>{t('library.selected', { count: picked })}</span>
          <IconButton icon={PackageOpen} label={t('library.actions.openMany', { count: picked })} onClick={() => executeCommand('library.openSelected')} />
          <IconButton icon={Trash2} label={t('library.actions.deleteMany', { count: picked })} onClick={() => executeCommand('library.deleteSelected')} />
          <IconButton icon={X} label={t('library.clearSelection')} onClick={() => select(null)} />
        </div>
      )}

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
