'use client'

import { History, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent, DialogTitle, Icon, Kbd } from '@kivora/nextjs'
import { buildPaletteEntries, recentPaletteIds, rememberPaletteEntry, type PaletteEntry } from '@/lib/commands/palette'
import { rankEntries } from '@/lib/commands/palette-rank'
import { useDialogStore } from '@/stores/dialog-store'

const PALETTE_LIMIT = 8

/** Label with the matched characters highlighted. */
function Highlighted({ text, indices }: { text: string; indices: number[] }) {
  if (!indices.length) return <>{text}</>
  const set = new Set(indices)
  const chars = Array.from(text)
  const parts: { text: string; hit: boolean }[] = []
  chars.forEach((c, i) => {
    const hit = set.has(i)
    const last = parts[parts.length - 1]
    if (last && last.hit === hit) last.text += c
    else parts.push({ text: c, hit })
  })
  return <>{parts.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</>
}

function PaletteBody({ onClose, initialQuery }: { onClose: () => void; initialQuery: string }) {
  const { t, i18n } = useTranslation()
  const [query, setQuery] = useState(initialQuery)
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  // Built when the palette opens (labels follow the current language; handlers registered since boot).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const entries = useMemo(() => buildPaletteEntries(), [i18n.language])
  const recent = useMemo(() => recentPaletteIds(), [])
  // At most 8 results: the palette is for jumping, not browsing.
  const results = useMemo(() => rankEntries(entries, query, recent, PALETTE_LIMIT), [entries, query, recent])
  const current = Math.min(active, Math.max(0, results.length - 1))

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${current}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [current])

  const run = (entry: PaletteEntry) => {
    rememberPaletteEntry(entry.id)
    onClose()
    // After the dialog closes, so focus returns to the app before the command (it may open another dialog).
    setTimeout(() => entry.run(), 0)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const n = results.length
    if (!n) return
    if (e.key === 'ArrowDown') setActive((current + 1) % n)
    else if (e.key === 'ArrowUp') setActive((current - 1 + n) % n)
    else if (e.key === 'PageDown') setActive(Math.min(n - 1, current + 8))
    else if (e.key === 'PageUp') setActive(Math.max(0, current - 8))
    else if (e.key === 'Enter') run(results[current]!.entry)
    else return
    e.preventDefault()
  }

  return (
    <>
      <div className="palette-search">
        <Icon icon={Search} size={15} />
        <input
          autoFocus
          value={query}
          placeholder={t('palette.placeholder')}
          aria-label={t('menu.commandPalette')}
          aria-controls="palette-list"
          aria-activedescendant={results.length ? `palette-item-${current}` : undefined}
          role="combobox"
          aria-expanded
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className="palette-list" id="palette-list" role="listbox" ref={listRef}>
        {results.length === 0 && <p className="palette-empty">{t('palette.empty')}</p>}
        {results.map(({ entry, indices, recent: isRecent }, i) => (
          <button
            key={entry.id}
            id={`palette-item-${i}`}
            data-index={i}
            role="option"
            aria-selected={i === current}
            className={i === current ? 'palette-item active' : 'palette-item'}
            tabIndex={-1}
            onMouseMove={() => i !== current && setActive(i)}
            onClick={() => run(entry)}
          >
            <span className="palette-label">
              <Highlighted text={entry.label} indices={indices} />
            </span>
            {isRecent && !query && <Icon icon={History} size={12} className="palette-recent" aria-label={t('palette.recent')} />}
            <span className="palette-group">{entry.group}</span>
            {entry.shortcut && (
              <Kbd size="sm" variant="outline">
                {entry.shortcut}
              </Kbd>
            )}
          </button>
        ))}
      </div>
      <div className="palette-footer">
        <span>
          <Kbd size="sm" variant="outline">↑↓</Kbd> {t('palette.navigate')}
        </span>
        <span>
          <Kbd size="sm" variant="outline">Enter</Kbd> {t('palette.run')}
        </span>
        <span>
          <Kbd size="sm" variant="outline">Esc</Kbd> {t('palette.close')}
        </span>
      </div>
    </>
  )
}

/** Command palette (Ctrl+Shift+P / F1): search and run any command of the app. */
export function CommandPalette() {
  const { t } = useTranslation()
  const open = useDialogStore((s) => s.paletteOpen)
  const setOpen = useDialogStore((s) => s.setPaletteOpen)
  const initialQuery = useDialogStore((s) => s.paletteQuery)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="palette-dialog">
        <DialogTitle className="visually-hidden">{t('menu.commandPalette')}</DialogTitle>
        {/* Mounted only while open: query and selection start fresh every time. */}
        {open && <PaletteBody onClose={() => setOpen(false)} initialQuery={initialQuery} />}
      </DialogContent>
    </Dialog>
  )
}
