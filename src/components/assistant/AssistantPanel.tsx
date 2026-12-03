'use client'

import { Eraser, Info, Lightbulb, Send, Sparkles, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, ScrollArea, Textarea } from '@kivora/nextjs'
import { PanelHeader } from '@/components/layout/workbench/PanelHeader'
import { IconButton } from '@/components/ui/IconButton'
import { buildContext } from '@/ai/assistant/context'
import { localAssistant } from '@/ai/assistant/local-provider'
import type { AssistantAction } from '@/ai/assistant/types'
import { PROVIDER_MODEL, currentProvider } from '@/lib/ai/generate'
import { TEXTURE_MODEL } from '@/lib/ai/texture'
import { executeCommand } from '@/lib/commands/app-commands'
import { useAiStore } from '@/stores/ai-store'
import { useAssistantStore } from '@/stores/assistant-store'
import { selectDirty, useDocumentStore } from '@/stores/document-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type { LocalAiProviderId } from '@shared/types/ai'

const provider = localAssistant
const PROFILE_NAMES: Record<string, string> = { unity: 'Unity', unreal: 'Unreal Engine', godot: 'Godot', web: 'Web' }

/** AI assistant panel (B6.4): scene-aware suggestions and natural-language commands. */
export function AssistantPanel() {
  const { t } = useTranslation()
  const scene = useDocumentStore((s) => s.history.present.scene)
  const activeId = useDocumentStore((s) => s.selection.activeId)
  const dirty = useDocumentStore(selectDirty)
  const workspace = useWorkspaceStore((s) => s.active)
  const models = useAiStore((s) => s.models)
  const messages = useAssistantStore((s) => s.messages)
  const [text, setText] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  const ctx = useMemo(() => {
    const ready = (id: string) => {
      const m = models.find((x) => x.info.id === id)
      return m ? m.status.state === 'installed' : null
    }
    const shape = currentProvider().provider
    return buildContext({
      scene,
      activeId,
      workspace,
      dirty,
      shapeModelReady: shape.kind === 'local' ? ready(PROVIDER_MODEL[shape.id as LocalAiProviderId]) : null,
      textureModelReady: ready(TEXTURE_MODEL),
    })
  }, [scene, activeId, workspace, dirty, models])
  const tips = useMemo(() => provider.suggest(ctx), [ctx])

  useEffect(() => endRef.current?.scrollIntoView({ block: 'end' }), [messages.length])

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    const value = text.trim()
    if (!value) return
    setText('')
    const store = useAssistantStore.getState()
    store.push({ from: 'user', text: value })
    store.push({ from: 'assistant', ...(await provider.reply(value, ctx)) })
  }

  /** Translates command arguments (workspace / primitive / profile) inside action labels. */
  const label = (a: AssistantAction) => {
    const p: Record<string, string | number> = { ...(a.labelParams ?? {}) }
    if (typeof p.workspace === 'string') p.workspace = t(`workspaces.${p.workspace}`)
    if (typeof p.what === 'string') p.what = t(`tools.${p.what}`)
    if (typeof p.profile === 'string') p.profile = p.profile === 'print' ? t('options.choices.print3d') : (PROFILE_NAMES[p.profile] ?? p.profile)
    return t(a.labelKey, p)
  }
  const actions = (list: AssistantAction[], prefix: string | number) =>
    list.length > 0 && (
      <div className="assistant-actions">
        {list.map((a, i) => (
          <Button key={`${prefix}-${i}`} size="sm" variant="outline" onClick={() => executeCommand(a.command)}>
            {label(a)}
          </Button>
        ))}
      </div>
    )

  return (
    <aside className="assistant-panel" aria-label={t('assistant.title')}>
      <PanelHeader
        title={t('assistant.title')}
        actions={messages.length > 0 && <IconButton icon={Eraser} label={t('assistant.clear')} onClick={() => useAssistantStore.getState().clear()} />}
      />
      <ScrollArea className="panel-body assistant-body">
        <section className="assistant-section">
          <h3 className="assistant-heading">
            <Icon icon={Lightbulb} size={12} /> {t('assistant.suggestions')}
          </h3>
          {tips.length === 0 && <p className="option-note">{t('assistant.allGood')}</p>}
          {tips.map((s) => (
            <div key={s.id} className={`assistant-tip ${s.level}`}>
              <strong>
                <Icon icon={s.level === 'warn' ? TriangleAlert : Info} size={12} /> {t(s.titleKey, s.params ?? {})}
              </strong>
              <p>{t(s.bodyKey, s.params ?? {})}</p>
              {actions(s.actions, s.id)}
            </div>
          ))}
        </section>

        <section className="assistant-section">
          <h3 className="assistant-heading">
            <Icon icon={Sparkles} size={12} /> {t('assistant.chat')}
          </h3>
          {messages.length === 0 && <p className="option-note">{t('assistant.examples')}</p>}
          <div className="assistant-messages" role="log" aria-live="polite">
            {messages.map((m) =>
              m.from === 'user' ? (
                <p key={m.id} className="assistant-msg user">
                  {m.text}
                </p>
              ) : (
                <div key={m.id} className="assistant-msg assistant">
                  <p>{t(m.textKey, m.params ?? {})}</p>
                  {actions(m.actions, m.id)}
                </div>
              ),
            )}
            <div ref={endRef} />
          </div>
        </section>
      </ScrollArea>
      <form className="assistant-input" onSubmit={(e) => void submit(e)}>
        <Textarea
          value={text}
          rows={2}
          maxLength={500}
          placeholder={t('assistant.placeholder')}
          aria-label={t('assistant.placeholder')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void submit()
            }
          }}
        />
        <IconButton icon={Send} label={t('assistant.send')} disabled={!text.trim()} onClick={() => void submit()} />
      </form>
      <p className="assistant-note">{t('assistant.localNote')}</p>
    </aside>
  )
}
