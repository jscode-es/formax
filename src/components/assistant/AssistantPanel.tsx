'use client'

import { Bot, ChevronRight, CircleCheck, CircleStop, Eraser, Info, Lightbulb, Send, Sparkles, TriangleAlert, Wrench } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Icon, ScrollArea, Textarea } from '@kivora/nextjs'
import { AppSelect } from '@/components/ui/AppSelect'
import { AgentModelPicker } from './AgentModelPicker'
import { PanelHeader } from '@/components/layout/workbench/PanelHeader'
import { IconButton } from '@/components/ui/IconButton'
import { Markdown } from '@/components/ui/Markdown'
import { buildContext } from '@/ai/assistant/context'
import { localAssistant } from '@/ai/assistant/local-provider'
import type { AssistantAction } from '@/ai/assistant/types'
import { PROVIDER_MODEL, currentProvider } from '@/lib/ai/generate'
import { TEXTURE_MODEL } from '@/lib/ai/texture'
import { cancelAgentSession, discardAgentSession, keepAgentSession, refreshAgents, runAgentSession } from '@/lib/agent/agent-session'
import { downloadLocalLlm, llmUsable, resetLocalLlmHistory, runLocalLlmTurn } from '@/lib/ai/local-llm'
import { executeCommand } from '@/lib/commands/app-commands'
import { useAiStore } from '@/stores/ai-store'
import { useAssistantStore, type AssistantEngine, type AssistantMessage } from '@/stores/assistant-store'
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
  const engine = useAssistantStore((s) => s.engine)
  const agents = useAssistantStore((s) => s.agents)
  const running = useAssistantStore((s) => s.running)
  const llm = useAssistantStore((s) => s.llm)
  const [text, setText] = useState('')

  useEffect(() => {
    void refreshAgents()
  }, [])
  const engineOptions = [
    { value: 'local', label: llmUsable(llm) ? t('assistant.engines.localLlm', { model: llm!.model.name }) : t('assistant.engines.local') },
    ...agents.map((a) => ({
      value: a.id,
      label: `${a.name}${!a.supported ? ` — ${t('assistant.engines.pending')}` : !a.available ? ` — ${t('assistant.engines.notInstalled')}` : ''}`,
      isDisabled: !a.supported || !a.available,
    })),
  ]
  const agentInfo = agents.find((a) => a.id === engine)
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

  // Braces matter: recent Chromium returns a Promise from scrollIntoView, and React would call it as the cleanup.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.length, running])

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    const value = text.trim()
    if (!value) return
    setText('')
    const store = useAssistantStore.getState()
    store.push({ from: 'user', text: value })
    if (store.engine !== 'local') return void runAgentSession(store.engine, value)
    // Local model ready: it answers and edits the scene with the tools. Otherwise the rule-based assistant.
    if (llmUsable(store.llm)) return void runLocalLlmTurn(value)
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
        actions={messages.length > 0 && <IconButton icon={Eraser} label={t('assistant.clear')} onClick={() => {
          useAssistantStore.getState().clear()
          resetLocalLlmHistory()
        }} />}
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
          <AppSelect
            aria-label={t('assistant.engines.label')}
            isSearchable={false}
            options={engineOptions}
            value={engineOptions.find((o) => o.value === engine) ?? engineOptions[0]}
            onChange={(o) => o && useAssistantStore.getState().setEngine(o.value as AssistantEngine)}
            isDisabled={!!running}
            menuPlacement="auto"
          />
          {/* Model and effort of the chosen agent (also in Settings › AI); used from the next message. */}
          {(engine === 'claude' || engine === 'copilot') && <AgentModelPicker agent={engine} compact />}
          {messages.length === 0 && <p className="option-note">{t(engine === 'local' ? 'assistant.examples' : 'assistant.agent.examples')}</p>}
          <div className="assistant-messages" role="log" aria-live="polite">
            {groupTools(messages).map((m, i, all) => {
              if (Array.isArray(m)) {
                // Consecutive tool calls: one folded block; the last one stays "in progress" while running.
                const active = !!running && i === all.length - 1
                return <ToolSteps key={`steps-${m[0]!.id}`} steps={m} active={active} />
              }
              switch (m.from) {
                case 'user':
                  return (
                    <p key={m.id} className="assistant-msg user">
                      {m.text}
                    </p>
                  )
                case 'assistant':
                  return (
                    <div key={m.id} className="assistant-msg assistant">
                      <p>{t(m.textKey, m.params ?? {})}</p>
                      {actions(m.actions, m.id)}
                    </div>
                  )
                case 'agent':
                  return (
                    <div key={m.id} className="assistant-msg assistant agent">
                      <span className="assistant-agent-name">
                        <Icon icon={Bot} size={11} /> {m.agent}
                      </span>
                      <Markdown text={m.text} />
                    </div>
                  )
                case 'proposal':
                  return <AgentProposal key={m.id} id={m.id} sessionId={m.sessionId} agent={m.agent} resolved={m.resolved} />
                case 'status':
                  return (
                    <p key={m.id} className={`assistant-status ${m.tone ?? ''}`}>
                      <Icon icon={m.tone === 'error' ? TriangleAlert : m.tone === 'ok' ? CircleCheck : Sparkles} size={11} /> {t(m.textKey, m.params ?? {})}
                    </p>
                  )
              }
            })}
            {running && !(messages[messages.length - 1]?.from === 'tool') && <ThinkingIndicator />}
            <div ref={endRef} />
          </div>
        </section>
      </ScrollArea>
      <form className="assistant-input" onSubmit={(e) => void submit(e)}>
        <Textarea
          value={text}
          rows={2}
          maxLength={500}
          placeholder={t(engine === 'local' ? 'assistant.placeholder' : 'assistant.agent.placeholder')}
          disabled={!!running}
          aria-label={t('assistant.placeholder')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void submit()
            }
          }}
        />
        {running ? (
          <IconButton icon={CircleStop} label={t('assistant.agent.stop')} onClick={cancelAgentSession} />
        ) : (
          <IconButton icon={Send} label={t('assistant.send')} disabled={!text.trim()} onClick={() => void submit()} />
        )}
      </form>
      <p className="assistant-note">
        {engine !== 'local' ? (
          t('assistant.agent.note', { agent: agentInfo?.name ?? engine })
        ) : llmUsable(llm) ? (
          t('assistant.llm.note', { model: llm!.model.name })
        ) : llm?.state === 'downloading' ? (
          t('assistant.llm.downloading', { model: llm.model.name })
        ) : llm ? (
          <>
            {t('assistant.localNote')}{' '}
            <button type="button" className="assistant-link" onClick={() => void downloadLocalLlm()}>
              {t('assistant.llm.download', { model: llm.model.name, size: (llm.model.sizeBytes / 1e9).toFixed(1) })}
            </button>
          </>
        ) : (
          t('assistant.localNote')
        )}
      </p>
    </aside>
  )
}

/** Animated "thinking" bubble while the local model or an agent works; names the tool in use. */
/** Keep or discard what an agent session changed (it is one history step). */
function AgentProposal({ id, sessionId, agent, resolved }: { id: number; sessionId: string; agent: string; resolved?: 'kept' | 'discarded' }) {
  const { t } = useTranslation()
  // Re-render when the history changes: discarding is only possible while it is the last step.
  const canDiscard = useDocumentStore((s) => s.history.past[s.history.past.length - 1]?.mergeKey === `group:${sessionId}`)
  if (resolved) {
    return (
      <p className={`assistant-status ${resolved === 'kept' ? 'ok' : ''}`}>
        <Icon icon={CircleCheck} size={11} /> {t(resolved === 'kept' ? 'assistant.agent.kept' : 'assistant.agent.discarded', { agent })}
      </p>
    )
  }
  return (
    <div className="assistant-msg assistant">
      <p>{t('assistant.agent.proposal', { agent })}</p>
      <div className="assistant-actions">
        <Button size="sm" onClick={() => keepAgentSession(id)}>
          {t('assistant.agent.keep')}
        </Button>
        <Button size="sm" variant="outline" disabled={!canDiscard} title={canDiscard ? undefined : t('assistant.agent.cannotDiscard')} onClick={() => discardAgentSession(id, sessionId)}>
          {t('assistant.agent.discard')}
        </Button>
      </div>
    </div>
  )
}

function ThinkingIndicator() {
  const { t } = useTranslation()
  const last = useAssistantStore((s) => s.messages[s.messages.length - 1])
  const label = last?.from === 'tool' ? t('assistant.usingTool', { tool: last.name }) : t('assistant.thinking')
  return (
    <div className="assistant-msg assistant assistant-thinking" role="status" aria-live="polite">
      <span className="assistant-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span>{label}</span>
    </div>
  )
}

type ToolMessage = Extract<AssistantMessage, { from: 'tool' }>

/** Folds runs of consecutive tool messages into arrays (rendered as one block). */
function groupTools(messages: AssistantMessage[]): (AssistantMessage | ToolMessage[])[] {
  const out: (AssistantMessage | ToolMessage[])[] = []
  for (const m of messages) {
    const last = out[out.length - 1]
    if (m.from === 'tool') {
      if (Array.isArray(last)) last.push(m)
      else out.push([m])
    } else out.push(m)
  }
  return out
}

/** "N steps done" (folded) or "Working · N steps" (live) with the tools used, repeats counted. */
function ToolSteps({ steps, active }: { steps: ToolMessage[]; active: boolean }) {
  const { t } = useTranslation()
  const counts: { name: string; n: number }[] = []
  for (const s of steps) {
    const prev = counts[counts.length - 1]
    if (prev?.name === s.name) prev.n++
    else counts.push({ name: s.name, n: 1 })
  }
  return (
    <details className={active ? 'assistant-steps active' : 'assistant-steps'}>
      <summary>
        <Icon icon={ChevronRight} size={12} className="assistant-steps-chevron" />
        {active ? (
          <>
            <span className="assistant-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            {t('assistant.steps.working', { count: steps.length, tool: steps[steps.length - 1]!.name })}
          </>
        ) : (
          <>
            <Icon icon={CircleCheck} size={12} className="assistant-steps-done" />
            {t('assistant.steps.done', { count: steps.length })}
          </>
        )}
      </summary>
      <ul>
        {counts.map((c, i) => (
          <li key={`${c.name}-${i}`}>
            <Icon icon={Wrench} size={11} />
            <span className="assistant-steps-name">{c.name}</span>
            {c.n > 1 && <span className="assistant-steps-count">×{c.n}</span>}
          </li>
        ))}
      </ul>
    </details>
  )
}
