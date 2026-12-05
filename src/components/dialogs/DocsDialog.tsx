'use client'

import { ArrowRight, BookOpen, Keyboard, Search } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogTitle, Icon, Input, ScrollArea } from '@kivora/nextjs'
import { Markdown } from '@/components/ui/Markdown'
import { helpTopics } from '@/help'
import { searchTopics, topicForWorkspace, type HelpSection } from '@/help/topics'
import { useDialogStore } from '@/stores/dialog-store'
import { useWorkspaceStore } from '@/stores/workspace-store'

const SECTIONS: HelpSection[] = ['start', 'workspaces', 'ai', 'more']

/** Help › Documentation (F1): topics on the left, searchable; opens on the active workspace's topic. */
export function DocsDialog() {
  const open = useDialogStore((s) => s.help === 'docs')
  const openHelp = useDialogStore((s) => s.openHelp)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && openHelp(null)}>
      <DialogContent className="settings-dialog docs-dialog">
        {/* Mounted on each opening: starts on the requested topic or the active workspace's. */}
        <DocsContent />
      </DialogContent>
    </Dialog>
  )
}

function DocsContent() {
  const { t, i18n } = useTranslation()
  const openHelp = useDialogStore((s) => s.openHelp)
  const topics = useMemo(() => helpTopics(i18n.language), [i18n.language])
  const [activeId, setActiveId] = useState(() => {
    const requested = useDialogStore.getState().helpTopic
    return (requested && topics.find((x) => x.id === requested)?.id) || topicForWorkspace(topics, useWorkspaceStore.getState().active)!.id
  })
  const [query, setQuery] = useState('')

  const found = useMemo(() => searchTopics(topics, query), [topics, query])
  const searching = query.trim().length > 0
  // While searching, show the best match unless the chosen topic is still among the results.
  const active = (searching ? found.find((x) => x.id === activeId) ?? found[0] : topics.find((x) => x.id === activeId)) ?? null

  const goTo = () => {
    if (!active?.workspace) return
    useWorkspaceStore.getState().setActive(active.workspace)
    openHelp(null)
  }

  return (
    <>
      <DialogTitle className="settings-title help-title">
        <Icon icon={BookOpen} size={16} />
        {t('menu.docs')}
      </DialogTitle>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('menu.docs')}>
          <div className="settings-search">
            <Icon icon={Search} size={14} />
            <Input value={query} onChange={(e) => setQuery(e.currentTarget.value)} placeholder={t('docs.search')} aria-label={t('docs.search')} autoFocus />
          </div>
          <div className="settings-nav-list docs-nav-list">
            {searching ? (
              found.length ? (
                found.map((x) => (
                  <button key={x.id} type="button" className={active?.id === x.id ? 'settings-nav-item active' : 'settings-nav-item'} onClick={() => setActiveId(x.id)}>
                    <span>{x.title}</span>
                  </button>
                ))
              ) : (
                <p className="docs-empty">{t('docs.noResults')}</p>
              )
            ) : (
              SECTIONS.map((section) => (
                <Fragment key={section}>
                  <span className="docs-nav-heading">{t(`docs.sections.${section}`)}</span>
                  {topics
                    .filter((x) => x.section === section)
                    .map((x) => (
                      <button key={x.id} type="button" className={active?.id === x.id ? 'settings-nav-item active' : 'settings-nav-item'} onClick={() => setActiveId(x.id)}>
                        <span>{x.title}</span>
                      </button>
                    ))}
                </Fragment>
              ))
            )}
          </div>
          <button
            type="button"
            className="settings-nav-footer"
            onClick={() => openHelp('shortcuts')}
          >
            <span>{t('menu.shortcuts')}</span>
            <Icon icon={Keyboard} size={13} />
          </button>
        </nav>
        <ScrollArea className="settings-content docs-content">
          {active ? (
            <article className="docs-article" key={active.id}>
              <header className="docs-article-header">
                <h2>{active.title}</h2>
                {active.workspace && (
                  <Button variant="outline" size="sm" onClick={goTo}>
                    {t('docs.goToWorkspace')}
                    <Icon icon={ArrowRight} size={14} />
                  </Button>
                )}
              </header>
              <Markdown text={active.body} className="docs-body" />
            </article>
          ) : (
            <p className="settings-empty">{t('docs.noResults')}</p>
          )}
        </ScrollArea>
      </div>
    </>
  )
}
