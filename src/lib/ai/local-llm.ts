/**
 * Local language model for the assistant (llama.cpp + a Qwen model by tier, ADR 0044; see
 * electron/main/ai/llm and shared/ai/llm-catalog.ts).
 * At startup the app checks it and, when missing, downloads it as a background job (visible in
 * the job queue). The assistant then answers with it and edits the scene through the same tools
 * the CLI agents use; the whole conversation turn is one undo step.
 */
import { toast } from '@/lib/notify/toast'
import i18n from '@/i18n'
import { flushPendingEdits } from '@/lib/document/pending-edits'
import { mcpToolList, toolByName } from '@/lib/agent/scene-tools'
import { runJob } from '@/lib/jobs/queue'
import { useAssistantStore } from '@/stores/assistant-store'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { setting } from '@/stores/settings-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type { LlmContentPart, LlmMessage, LlmStatus, LlmTool } from '@shared/types/llm'

const t = i18n.t.bind(i18n)
let downloadRunning = false

export const llmUsable = (s: LlmStatus | null) => s?.state === 'ready' || s?.state === 'running'

export async function refreshLocalLlm(): Promise<LlmStatus | null> {
  const api = window.formax
  if (!api) return null
  await api.llm.select(setting('localLlmModel'))
  const status = await api.llm.status()
  useAssistantStore.getState().setLlm(status)
  return status
}

/** Boot: make sure the assistant has a model (downloads it when allowed by Settings › AI). */
export async function checkLocalLlm(): Promise<void> {
  const status = await refreshLocalLlm()
  if (status && !llmUsable(status) && status.state !== 'downloading' && setting('localLlmAuto')) void downloadLocalLlm()
}

/** Downloads the runtime and the model as one background job with real progress. */
export async function downloadLocalLlm(): Promise<boolean> {
  const api = window.formax
  if (!api || downloadRunning) return false
  downloadRunning = true
  const status = useAssistantStore.getState().llm
  const name = status?.model.name ?? 'ForMax Assistant'
  try {
    const ok = await runJob({
      labelKey: 'llm.jobLabel',
      labelParams: { name },
      run: ({ signal, setProgress }) => {
        void refreshLocalLlm()
        // The runtime is small (~20–30 MB): 5 % of the bar; the model is the rest.
        const off = api.llm.onProgress((p) => {
          if (p.progress == null) return
          setProgress(p.phase === 'runtime' ? p.progress * 0.05 : p.phase === 'model' ? 0.05 + p.progress * 0.95 : 0.05)
        })
        const onAbort = () => api.llm.cancel()
        signal.addEventListener('abort', onAbort, { once: true })
        return api.llm
          .ensure()
          .then(() => true)
          .finally(() => {
            off()
            signal.removeEventListener('abort', onAbort)
          })
      },
    })
    await refreshLocalLlm()
    if (ok) toast.success(t('llm.ready', { name }))
    return !!ok
  } finally {
    downloadRunning = false
  }
}

/**
 * Small models follow the language of their instructions far better than a "reply in X" note,
 * and drift to English after English tool results: so the instructions are written in the UI
 * language, and every user message carries a short (hidden) reminder.
 */
const INSTRUCTIONS: Record<string, string[]> = {
  es: [
    'Eres el asistente de ForMax, una aplicación de creación 3D. Solo puedes cambiar la escena llamando a las herramientas disponibles.',
    'Convenciones: el eje Y es vertical, las unidades son metros y los giros en grados. Llama primero a get_scene cuando necesites ids o posiciones.',
    'Haz el mínimo de cambios necesario. Si algo es ambiguo, elige valores razonables. Si ninguna herramienta sirve, responde brevemente.',
    'No inventes resultados de herramientas. Responde SIEMPRE en español, de forma breve y en Markdown, aunque las herramientas devuelvan texto en inglés.',
  ],
  en: [
    'You are the assistant of ForMax, a 3D creation app. You can change the open scene ONLY by calling the provided tools.',
    'Conventions: Y is up, units are metres, rotations are degrees. Call get_scene first when you need ids or positions.',
    'Make the smallest set of changes that fulfils the request. If something is ambiguous choose sensible defaults. When no tool fits, answer briefly.',
    'Never invent tool results. ALWAYS reply in English, briefly, in Markdown.',
  ],
}
const LANGUAGE_REMINDER: Record<string, string> = { es: '(Responde en español.)', en: '(Reply in English.)' }
// The small local model follows Spanish or English rules; other languages get the English ones.
const lang = () => (i18n.language?.startsWith('es') ? 'es' : 'en')

/** Viewport capture goes only to models that can see (Standard and up carry a vision projector). */
const canSee = () => !!useAssistantStore.getState().llm?.model.vision
const IMAGE_TOOLS = new Set(['capture_viewport', 'render_image', 'render_views'])

/** Tools for the local model: every scene tool; the image ones only when the model has vision. */
function llmTools(): LlmTool[] {
  return mcpToolList()
    .filter((tl) => canSee() || !IMAGE_TOOLS.has(tl.name))
    .map((tl) => ({ type: 'function', function: { name: tl.name, description: tl.description, parameters: tl.inputSchema } }))
}

function contextLine(): string {
  const scene = getScene()
  const { selection } = useDocumentStore.getState()
  const selected = selection.ids.map((id) => scene.nodes[id]).filter(Boolean).map((n) => `"${n!.name}" (id ${n!.id})`)
  const count = Object.keys(scene.nodes).length
  const workspace = useWorkspaceStore.getState().active
  return lang() === 'es'
    ? [`Espacio de trabajo: ${workspace}. ${count} objetos en la escena.`, selected.length ? `Seleccionado: ${selected.join(', ')} («esto/lo» se refiere a la selección).` : 'No hay nada seleccionado.'].join(' ')
    : [`Workspace: ${workspace}. ${count} objects in the scene.`, selected.length ? `Selected: ${selected.join(', ')} ("this/it" means the selection).` : 'Nothing is selected.'].join(' ')
}

/** Conversation memory for the local model: lives in the assistant store (persisted, cleared with the panel). */
export const resetLocalLlmHistory = () => {
  useAssistantStore.getState().setLlmHistory([])
}

const MAX_STEPS = 8

/** One user turn: model → tools → model … until it answers with text. */
export async function runLocalLlmTurn(prompt: string): Promise<void> {
  const api = window.formax
  const store = useAssistantStore.getState()
  if (!api || store.running) return
  const name = store.llm?.model.name ?? 'Local'
  const turnId = `llm_${Date.now().toString(36)}`
  flushPendingEdits()
  const doc = useDocumentStore.getState()
  const before = doc.history.past.length
  store.setRunning(turnId)
  doc.setGroup({ key: turnId, labelKey: 'history.agent', labelParams: { agent: name } })

  const tools = llmTools()
  const messages: LlmMessage[] = [
    { role: 'system', content: `${INSTRUCTIONS[lang()]!.join('\n')}\n${contextLine()}` },
    ...store.llmHistory.slice(-12),
    { role: 'user', content: `${prompt}\n\n${LANGUAGE_REMINDER[lang()]}` },
  ]
  let answer = ''
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      if (useAssistantStore.getState().running !== turnId) break // cancelled
      const res = await api.llm.chat({ messages, tools })
      if (!res.toolCalls.length) {
        answer = res.content?.trim() ?? ''
        break
      }
      messages.push({ role: 'assistant', content: res.content, tool_calls: res.toolCalls })
      const images: LlmContentPart[] = []
      for (const call of res.toolCalls) {
        useAssistantStore.getState().push({ from: 'tool', name: call.function.name })
        const tool = toolByName(call.function.name)
        let output: string
        if (!tool || (!canSee() && IMAGE_TOOLS.has(call.function.name))) output = `Unknown tool: ${call.function.name}`
        else {
          let args: unknown = {}
          try {
            args = call.function.arguments ? JSON.parse(call.function.arguments) : {}
          } catch {
            args = null
          }
          const result = args === null ? null : await tool.run(args)
          // Tool messages carry text only: images follow as one user message the model can look at.
          for (const c of result?.content ?? []) if (c.type === 'image' && canSee() && images.length < 4) images.push({ type: 'image_url', image_url: { url: `data:${c.mimeType};base64,${c.data}` } })
          output = result
            ? result.content.map((c) => (c.type === 'text' ? c.text : '[image]')).join('\n').slice(0, 12_000) + (result.isError ? '\n(error)' : '')
            : 'Invalid JSON arguments'
        }
        messages.push({ role: 'tool', content: output, tool_call_id: call.id })
      }
      if (images.length) messages.push({ role: 'user', content: [{ type: 'text', text: lang() === 'es' ? 'Imágenes devueltas por las herramientas:' : 'Images returned by the tools:' }, ...images] })
    }
    const s = useAssistantStore.getState()
    if (answer) s.push({ from: 'agent', agent: name, text: answer })
    const changed = useDocumentStore.getState().history.past.length > before
    s.push({ from: 'status', textKey: changed ? 'assistant.agent.doneChanged' : 'assistant.agent.doneNoChange', tone: 'ok' })
    s.setLlmHistory([...s.llmHistory, { role: 'user' as const, content: prompt }, ...(answer ? [{ role: 'assistant' as const, content: answer }] : [])])
  } catch (err) {
    const message = (err as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    useAssistantStore.getState().push({ from: 'status', textKey: 'assistant.agent.error', params: { message }, tone: 'error' })
    void refreshLocalLlm()
  } finally {
    useDocumentStore.getState().setGroup(null)
    if (useAssistantStore.getState().running === turnId) useAssistantStore.getState().setRunning(null)
  }
}
