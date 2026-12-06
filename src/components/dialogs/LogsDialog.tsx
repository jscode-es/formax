'use client'

import { ClipboardCopy, FolderOpen, ScrollText, Search, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogTitle, Icon, Input, Switch, ToggleGroup, ToggleGroupItem } from '@kivora/nextjs'
import { AppSelect } from '@/components/ui/AppSelect'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import { formatEntry, LOG_SOURCES, LOG_VIEW_LIMIT, type LogEntry, type LogLevel, type LogSource } from '@shared/logging/log-entry'
import type { LogSessionInfo } from '@shared/types/formax-api'

/** Lowest level shown: "all" includes the detail lines. */
type LevelFilter = 'all' | 'info' | 'warn' | 'error'
const LEVEL_RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }
const FILTER_RANK: Record<LevelFilter, number> = { all: 0, info: 1, warn: 2, error: 3 }
/** Rows drawn at once (the newest matching ones): enough to read, light enough to stay smooth. */
const MAX_ROWS = 2000

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
const clock = (t: number) => {
  const d = new Date(t)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`)

/** Help › Activity log: what the app does, live, with older sessions, filters and search. */
export function LogsDialog() {
  const open = useDialogStore((s) => s.help === 'logs')
  const openHelp = useDialogStore((s) => s.openHelp)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && openHelp(null)}>
      <DialogContent className="settings-dialog logs-dialog">
        {/* Mounted on each opening: reads the sessions and follows the current one. */}
        <LogsContent />
      </DialogContent>
    </Dialog>
  )
}

function LogsContent() {
  const { t, i18n } = useTranslation()
  const api = typeof window !== 'undefined' ? window.formax?.log : undefined
  const [sessions, setSessions] = useState<LogSessionInfo[]>([])
  const [session, setSession] = useState<string | null>(null)
  const [entries, setEntries] = useState<LogEntry[]>([])
  const [level, setLevel] = useState<LevelFilter>('info')
  const [source, setSource] = useState<LogSource | 'all'>('all')
  const [query, setQuery] = useState('')
  const [follow, setFollow] = useState(true)
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set())
  const listRef = useRef<HTMLDivElement>(null)

  const viewingCurrent = session === null || sessions.find((s) => s.name === session)?.current === true

  useEffect(() => {
    void api?.sessions().then(setSessions).catch(() => setSessions([]))
  }, [api])

  // Entries of the chosen session; the current one keeps receiving new entries.
  useEffect(() => {
    if (!api) return
    let alive = true
    void api.read(session ?? undefined).then((list) => alive && setEntries(list)).catch(() => alive && setEntries([]))
    const off = viewingCurrent
      ? api.onEntries((batch) => setEntries((prev) => {
          const next = prev.concat(batch)
          return next.length > LOG_VIEW_LIMIT ? next.slice(next.length - LOG_VIEW_LIMIT) : next
        }))
      : undefined
    return () => {
      alive = false
      off?.()
    }
  }, [api, session, viewingCurrent])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const min = FILTER_RANK[level]
    const out: { e: LogEntry; i: number }[] = []
    for (let i = entries.length - 1; i >= 0 && out.length < MAX_ROWS; i--) {
      const e = entries[i]!
      if (LEVEL_RANK[e.level] < min || (source !== 'all' && e.source !== source)) continue
      if (q && !`${e.message} ${e.detail ?? ''}`.toLowerCase().includes(q)) continue
      out.push({ e, i })
    }
    return out.reverse()
  }, [entries, level, source, query])

  // Following: stay at the bottom as entries arrive.
  useEffect(() => {
    if (follow && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [shown, follow])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown.map(({ e }) => formatEntry(e)).join('\n'))
      toast.success(t('logs.copied', { count: shown.length }))
    } catch {
      toast.error(t('about.copyFailed'))
    }
  }

  const deleteOld = async () => {
    const ok = await useDialogStore.getState().askConfirm({ title: t('logs.deleteOld'), description: t('logs.deleteOldConfirm'), confirmLabel: t('logs.delete'), danger: true })
    if (!ok || !api) return
    const removed = await api.deleteOld()
    toast.success(t('logs.deleted', { count: removed }))
    setSession(null)
    setSessions(await api.sessions())
  }

  const sessionOptions = sessions.map((s) => ({
    value: s.name,
    label: `${new Date(s.startedAt).toLocaleString(i18n.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${size(s.bytes)}${s.current ? ` · ${t('logs.current')}` : ''}`,
  }))
  const selected = sessionOptions.find((o) => o.value === session) ?? sessionOptions.find((o) => sessions.find((s) => s.name === o.value)?.current) ?? null
  const sourceOptions = [{ value: 'all', label: t('logs.allSources') }, ...LOG_SOURCES.map((s) => ({ value: s, label: t(`logs.sources.${s}`) }))]

  return (
    <>
      <DialogTitle className="settings-title help-title">
        <Icon icon={ScrollText} size={16} />
        {t('menu.logs')}
      </DialogTitle>
      <div className="logs-toolbar">
        <div className="logs-session">
          <AppSelect
            aria-label={t('logs.session')}
            isSearchable={false}
            options={sessionOptions}
            value={selected}
            onChange={(o) => o && setSession(sessions.find((s) => s.name === o.value)?.current ? null : o.value)}
            menuPlacement="auto"
          />
        </div>
        <ToggleGroup type="single" value={level} onValueChange={(v) => v && setLevel(v as LevelFilter)} className="library-origins">
          {(['all', 'info', 'warn', 'error'] as const).map((l) => (
            <ToggleGroupItem key={l} value={l} size="sm" className="library-chip">
              {t(`logs.levels.${l}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="logs-source">
          <AppSelect aria-label={t('logs.source')} isSearchable={false} options={sourceOptions} value={sourceOptions.find((o) => o.value === source) ?? null} onChange={(o) => o && setSource(o.value as LogSource | 'all')} menuPlacement="auto" />
        </div>
        <div className="settings-search logs-search">
          <Icon icon={Search} size={14} />
          <Input value={query} onChange={(e) => setQuery(e.currentTarget.value)} placeholder={t('logs.search')} aria-label={t('logs.search')} />
        </div>
        {viewingCurrent && (
          <label className="logs-follow">
            <Switch checked={follow} onCheckedChange={(v: boolean) => setFollow(v)} />
            <span>{t('logs.follow')}</span>
          </label>
        )}
      </div>

      <div className="logs-list" ref={listRef} role="log" aria-live={viewingCurrent && follow ? 'polite' : 'off'} onWheel={() => follow && listRef.current && listRef.current.scrollTop + listRef.current.clientHeight < listRef.current.scrollHeight - 40 && setFollow(false)}>
        {!api && <p className="settings-empty">{t('project.desktopOnly')}</p>}
        {api && shown.length === 0 && <p className="settings-empty">{t('logs.empty')}</p>}
        {shown.map(({ e, i }) => {
          const open = expanded.has(i)
          return (
            <div key={i} className={`logs-row level-${e.level}${e.detail ? ' has-detail' : ''}`} onClick={() => e.detail && setExpanded((s) => {
              const n = new Set(s)
              if (n.has(i)) n.delete(i)
              else n.add(i)
              return n
            })}>
              <span className="logs-time">{clock(e.t)}</span>
              <span className={`logs-level level-${e.level}`}>{t(`logs.levelShort.${e.level}`)}</span>
              <span className="logs-src">{t(`logs.sources.${e.source}`)}</span>
              <span className="logs-msg">{e.message}</span>
              {open && e.detail && <pre className="logs-detail">{e.detail}</pre>}
            </div>
          )
        })}
      </div>

      <div className="logs-footer">
        <span className="logs-count">{t('logs.count', { shown: shown.length, total: entries.length })}</span>
        <Button variant="ghost" size="sm" onClick={() => void deleteOld()} disabled={!api || sessions.length < 2}>
          <Icon icon={Trash2} size={14} />
          {t('logs.deleteOld')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void api?.openFolder()} disabled={!api}>
          <Icon icon={FolderOpen} size={14} />
          {t('logs.openFolder')}
        </Button>
        <Button size="sm" onClick={() => void copy()} disabled={!shown.length}>
          <Icon icon={ClipboardCopy} size={14} />
          {t('logs.copy')}
        </Button>
      </div>
    </>
  )
}
