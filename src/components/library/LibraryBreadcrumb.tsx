'use client'

import { ChevronRight, Library } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@kivora/nextjs'
import { collectionPath, useLibraryStore } from '@/stores/library-store'
import { collectionIcon } from './collection-icons'
import { acceptsDrop, readDrop } from './drag'

/** One crumb; also a drop target so items can be moved up the tree. */
function Crumb({ id, label, current }: { id: string | null; label: React.ReactNode; current: boolean }) {
  const { openCollection, moveAsset, moveCollection } = useLibraryStore()
  const [over, setOver] = useState(false)

  return (
    <button
      type="button"
      className={['crumb', current && 'current', over && 'drag-over'].filter(Boolean).join(' ')}
      aria-current={current ? 'page' : undefined}
      onClick={() => !current && openCollection(id)}
      onDragOver={(e) => {
        if (current || !acceptsDrop(e)) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const drop = readDrop(e)
        if (drop?.kind === 'asset') drop.ids.forEach((a) => moveAsset(a, id))
        if (drop?.kind === 'collection') moveCollection(drop.ids[0]!, id)
      }}
    >
      {label}
    </button>
  )
}

export function LibraryBreadcrumb() {
  const { t } = useTranslation()
  const collections = useLibraryStore((s) => s.collections)
  const currentId = useLibraryStore((s) => s.currentId)
  const path = collectionPath(collections, currentId)

  return (
    <nav className="library-breadcrumb" aria-label={t('library.collections.path')}>
      <Crumb
        id={null}
        current={currentId === null}
        label={
          <>
            <Icon icon={Library} size={12} />
            {t('library.title')}
          </>
        }
      />
      {path.map((c, i) => (
        <span key={c.id} className="crumb-wrap">
          <Icon icon={ChevronRight} size={11} className="crumb-sep" />
          <Crumb
            id={c.id}
            current={i === path.length - 1}
            label={
              <>
                <Icon icon={collectionIcon(c.icon)} size={12} style={{ color: c.color }} />
                {c.name}
              </>
            }
          />
        </span>
      ))}
    </nav>
  )
}
