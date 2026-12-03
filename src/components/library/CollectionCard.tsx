'use client'

import { Folder, FolderOpen, Palette, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent,
  ContextMenuSubTrigger, ContextMenuTrigger, Icon,
} from '@kivora/nextjs'
import { COLLECTION_COLORS, type LibraryCollection } from '@/library/types'
import { countAssets, useLibraryStore } from '@/stores/library-store'
import { CollectionDialog } from './CollectionDialog'
import { DRAG_COLLECTION, acceptsDrop, readDrop } from './drag'

/** Folder tile: click to open, drop assets or folders on it to move them inside. */
export function CollectionCard({ collection }: { collection: LibraryCollection }) {
  const { t } = useTranslation()
  const count = useLibraryStore((s) => countAssets(s.assets, s.collections, collection.id))
  const { openCollection, renameCollection, recolorCollection, deleteCollection, moveAsset, moveCollection } = useLibraryStore()
  const [dragOver, setDragOver] = useState(false)
  const [renaming, setRenaming] = useState(false)

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <button
            type="button"
            className={dragOver ? 'collection-card drag-over' : 'collection-card'}
            style={{ '--folder': collection.color } as React.CSSProperties}
            onClick={() => openCollection(collection.id)}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG_COLLECTION, collection.id)
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragOver={(e) => {
              if (!acceptsDrop(e)) return
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragOver(false)
              const drop = readDrop(e)
              if (drop?.kind === 'asset') moveAsset(drop.id, collection.id)
              if (drop?.kind === 'collection' && drop.id !== collection.id) moveCollection(drop.id, collection.id)
            }}
          >
            <span className="collection-card-icon">
              <Icon icon={dragOver ? FolderOpen : Folder} size={30} strokeWidth={1.4} />
            </span>
            <span className="collection-card-name">{collection.name}</span>
            <span className="collection-card-meta">{t('library.count', { count })}</span>
          </button>
        </ContextMenuTrigger>

        <ContextMenuContent className="menu-content">
          <ContextMenuItem onSelect={() => openCollection(collection.id)}>
            <Icon icon={FolderOpen} size={14} />
            {t('library.collections.open')}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => setRenaming(true)}>
            <Icon icon={Pencil} size={14} />
            {t('library.collections.rename')}
          </ContextMenuItem>
          <ContextMenuSub>
            <ContextMenuSubTrigger>
              <Icon icon={Palette} size={14} />
              {t('library.collections.color')}
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="menu-content color-menu">
              {COLLECTION_COLORS.map((c) => (
                <ContextMenuItem key={c} onSelect={() => recolorCollection(collection.id, c)} aria-label={c}>
                  <span className={c === collection.color ? 'color-dot active' : 'color-dot'} style={{ background: c }} />
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuSeparator />
          <ContextMenuItem className="danger" onSelect={() => deleteCollection(collection.id)}>
            <Icon icon={Trash2} size={14} />
            {t('library.collections.delete')}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      <CollectionDialog
        open={renaming}
        mode="rename"
        initialName={collection.name}
        onOpenChange={setRenaming}
        onSubmit={(name) => renameCollection(collection.id, name)}
      />
    </>
  )
}
