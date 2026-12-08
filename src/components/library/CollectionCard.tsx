'use client'

import { FolderOpen, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger, Icon } from '@kivora/nextjs'
import type { LibraryCollection } from '@/library/types'
import { countAssets, useLibraryStore } from '@/stores/library-store'
import { collectionIcon } from './collection-icons'
import { CollectionDialog } from './CollectionDialog'
import { DRAG_COLLECTION, acceptsDrop, readDrop } from './drag'

/** Folder tile: click to open, drop assets or folders on it to move them inside. */
export function CollectionCard({ collection }: { collection: LibraryCollection }) {
  const { t } = useTranslation()
  const count = useLibraryStore((s) => countAssets(s.assets, s.collections, collection.id))
  const { openCollection, updateCollection, deleteCollection, moveAsset, moveCollection } = useLibraryStore()
  const [dragOver, setDragOver] = useState(false)
  const [editing, setEditing] = useState(false)
  const CollectionIcon = collectionIcon(collection.icon)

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
              if (drop?.kind === 'asset') drop.ids.forEach((a) => moveAsset(a, collection.id))
              if (drop?.kind === 'collection' && drop.ids[0] !== collection.id) moveCollection(drop.ids[0]!, collection.id)
            }}
          >
            <span className="collection-card-icon">
              <Icon icon={dragOver ? FolderOpen : CollectionIcon} size={30} strokeWidth={1.4} />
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
          <ContextMenuItem onSelect={() => setEditing(true)}>
            <Icon icon={Pencil} size={14} />
            {t('library.collections.edit')}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem className="danger" onSelect={() => deleteCollection(collection.id)}>
            <Icon icon={Trash2} size={14} />
            {t('library.collections.delete')}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      <CollectionDialog
        open={editing}
        mode="edit"
        initial={{ name: collection.name, color: collection.color, icon: collection.icon }}
        onOpenChange={setEditing}
        onSubmit={(values) => updateCollection(collection.id, values)}
      />
    </>
  )
}
