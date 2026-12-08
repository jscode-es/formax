'use client'

import { Bone, Copy, CopyPlus, Download, Film, Folder, FolderInput, FolderOpen, Library, Pencil, Sparkles, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Badge, ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuSub,
  ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger,
  HoverCard, HoverCardContent, HoverCardTrigger, Icon,
} from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import type { LibraryAsset } from '@/library/types'
import { collectionPath, flattenCollections, scopeOf, useLibraryStore } from '@/stores/library-store'
import { copyAssetsTo } from '@/lib/library/library-service'
import { AssetThumbnail } from './AssetThumbnail'
import { collectionIcon } from './collection-icons'
import { DRAG_ASSET } from './drag'

const num = new Intl.NumberFormat('es-ES')
const date = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })

export function AssetPreview({ asset }: { asset: LibraryAsset }) {
  const { t } = useTranslation()
  return (
    <div className="asset-preview">
      <AssetThumbnail asset={asset} large />
      <div className="asset-preview-body">
        <div className="asset-preview-title">
          <strong>{asset.name}</strong>
          <Badge variant="outline">{asset.format.toUpperCase()}</Badge>
        </div>
        <dl>
          <dt>{t('library.origin')}</dt><dd>{t(`library.origins.${asset.origin}`)}</dd>
          <dt>{t('library.triangles')}</dt><dd>{num.format(asset.triangles)}</dd>
          <dt>{t('library.vertices')}</dt><dd>{num.format(asset.vertices)}</dd>
          <dt>{t('library.textures')}</dt><dd>{asset.textures}</dd>
          <dt>{t('library.created')}</dt><dd>{date.format(new Date(asset.createdAt))}</dd>
        </dl>
        {asset.prompt && (
          <p className="asset-preview-prompt">
            <Icon icon={Sparkles} size={12} /> {asset.prompt}
          </p>
        )}
      </div>
    </div>
  )
}

/**
 * Asset tile. Click selects it, Ctrl/Cmd+click adds or removes it, Shift+click selects the range
 * from the active one (`order` = visible asset ids). Drag it (with the rest of the selection)
 * onto a folder or a breadcrumb to move it; `showPath` shows its folder in search results.
 */
export function AssetCard({ asset, showPath, order }: { asset: LibraryAsset; showPath?: boolean; order: readonly string[] }) {
  const { t } = useTranslation()
  const selected = useLibraryStore((s) => s.selectedIds.includes(asset.id))
  const selectedIds = useLibraryStore((s) => s.selectedIds)
  const { select, toggleSelect, selectRange } = useLibraryStore.getState()
  const allCollections = useLibraryStore((s) => s.collections)
  // "Move to…" lists only the folders of the asset's own library.
  const scope = scopeOf(asset)
  const collections = allCollections.filter((c) => scopeOf(c) === scope)
  const other = scope === 'general' ? 'project' : 'general'
  const copyLabel = other === 'general' ? 'library.actions.copyToGeneral' : 'library.actions.copyToProject'
  const moveAsset = useLibraryStore((s) => s.moveAsset)
  const path = collectionPath(collections, asset.collectionId).map((c) => c.name).join(' / ')
  const open = () => executeCommand(`library.open:${asset.id}`)
  // Actions on the whole selection when this tile is part of a multi-selection.
  const many = selected && selectedIds.length > 1 ? selectedIds : null
  // The preview card would cover the context menu: it closes while the menu is open.
  const [hover, setHover] = useState(false)
  const [menu, setMenu] = useState(false)
  const onClick = (e: React.MouseEvent) => {
    if (e.shiftKey) selectRange(order, asset.id)
    else if (e.ctrlKey || e.metaKey) toggleSelect(asset.id)
    else select(asset.id)
  }

  return (
    <ContextMenu onOpenChange={(o) => (setMenu(o), o && setHover(false))}>
      <HoverCard openDelay={500} closeDelay={80} open={hover && !menu} onOpenChange={(o) => setHover(o && !menu)}>
        <ContextMenuTrigger asChild>
          <HoverCardTrigger asChild>
            <button
              type="button"
              className={selected ? 'asset-card selected' : 'asset-card'}
              onClick={onClick}
              // Right-click outside the selection works on this tile alone.
              onContextMenu={() => !selected && select(asset.id)}
              onDoubleClick={open}
              aria-label={asset.name}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_ASSET, (many ?? [asset.id]).join('\n'))
                e.dataTransfer.effectAllowed = 'move'
              }}
            >
              <div className="asset-card-media">
                <AssetThumbnail asset={asset} />
                <div className="asset-card-flags">
                  {asset.origin === 'ai' && <Icon icon={Sparkles} size={11} label={t('library.origins.ai')} />}
                  {asset.rigged && <Icon icon={Bone} size={11} label={t('library.rigged')} />}
                  {asset.animated && <Icon icon={Film} size={11} label={t('library.animated')} />}
                </div>
              </div>
              <span className="asset-card-name">{asset.name}</span>
              <span className="asset-card-meta">
                {showPath ? (
                  <>
                    <Icon icon={Folder} size={10} /> {path || t('library.title')}
                  </>
                ) : (
                  <>
                    {asset.format.toUpperCase()} · {num.format(asset.triangles)} △
                  </>
                )}
              </span>
            </button>
          </HoverCardTrigger>
        </ContextMenuTrigger>
        <HoverCardContent side="right" align="start" sideOffset={10} className="asset-hover">
          <AssetPreview asset={asset} />
        </HoverCardContent>
      </HoverCard>

      <ContextMenuContent className="menu-content">
        {many ? (
          <>
            <ContextMenuItem onSelect={() => executeCommand('library.openSelected')}><Icon icon={FolderOpen} size={14} />{t('library.actions.openMany', { count: many.length })}</ContextMenuItem>
            <ContextMenuSub>
              <ContextMenuSubTrigger><Icon icon={FolderInput} size={14} />{t('library.actions.moveTo')}</ContextMenuSubTrigger>
              <ContextMenuSubContent className="menu-content">
                <ContextMenuItem onSelect={() => many.forEach((id) => moveAsset(id, null))}>
                  <Icon icon={Library} size={14} />
                  {t('library.collections.root')}
                </ContextMenuItem>
                {flattenCollections(collections).map(({ c, depth }) => (
                  <ContextMenuItem key={c.id} onSelect={() => many.forEach((id) => moveAsset(id, c.id))}>
                    <span style={{ width: depth * 12 }} />
                    <Icon icon={collectionIcon(c.icon)} size={14} style={{ color: c.color }} />
                    {c.name}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
            <ContextMenuItem onSelect={() => void copyAssetsTo(many, other)}><Icon icon={CopyPlus} size={14} />{t(copyLabel)}</ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem className="danger" onSelect={() => executeCommand('library.deleteSelected')}><Icon icon={Trash2} size={14} />{t('library.actions.deleteMany', { count: many.length })}<ContextMenuShortcut>Supr</ContextMenuShortcut></ContextMenuItem>
          </>
        ) : (
          <>
        <ContextMenuItem onSelect={open}><Icon icon={FolderOpen} size={14} />{t('library.actions.open')}<ContextMenuShortcut>{t('library.doubleClick')}</ContextMenuShortcut></ContextMenuItem>
        <ContextMenuItem onSelect={() => executeCommand(`library.duplicate:${asset.id}`)}><Icon icon={Copy} size={14} />{t('library.actions.duplicate')}</ContextMenuItem>
        <ContextMenuItem onSelect={() => executeCommand(`library.rename:${asset.id}`)}><Icon icon={Pencil} size={14} />{t('library.actions.rename')}<ContextMenuShortcut>F2</ContextMenuShortcut></ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger><Icon icon={FolderInput} size={14} />{t('library.actions.moveTo')}</ContextMenuSubTrigger>
          <ContextMenuSubContent className="menu-content">
            <ContextMenuItem disabled={asset.collectionId === null} onSelect={() => moveAsset(asset.id, null)}>
              <Icon icon={Library} size={14} />
              {t('library.collections.root')}
            </ContextMenuItem>
            {flattenCollections(collections).map(({ c, depth }) => (
              <ContextMenuItem key={c.id} disabled={asset.collectionId === c.id} onSelect={() => moveAsset(asset.id, c.id)}>
                <span style={{ width: depth * 12 }} />
                <Icon icon={collectionIcon(c.icon)} size={14} style={{ color: c.color }} />
                {c.name}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        {/* Materials are shared by every project: nothing to copy. */}
        {asset.kind !== 'material' && <ContextMenuItem onSelect={() => void copyAssetsTo([asset.id], other)}><Icon icon={CopyPlus} size={14} />{t(copyLabel)}</ContextMenuItem>}
        <ContextMenuItem onSelect={() => executeCommand(`library.export:${asset.id}`)}><Icon icon={Download} size={14} />{t('library.actions.export')}</ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem className="danger" onSelect={() => executeCommand(`library.delete:${asset.id}`)}><Icon icon={Trash2} size={14} />{t('library.actions.delete')}<ContextMenuShortcut>Supr</ContextMenuShortcut></ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}
