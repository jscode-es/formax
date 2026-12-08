import { cloudAiEnabled } from './cloud-switch'
import { improvePromptRequest, reviewPrompt, type ReviewFocus } from '@/core/ai/art-director'
import { aiPromptOf, aiReferenceOf } from '@/core/commands/scene-commands'
import { primaryMesh } from '@/core/project/scene-ops'
import i18n from '@/i18n'
import { refreshAgents, runAgentSession } from '@/lib/agent/agent-session'
import { toast } from '@/lib/notify/toast'
import { useAiStore } from '@/stores/ai-store'
import { useAssistantStore } from '@/stores/assistant-store'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { useLayoutStore } from '@/stores/layout-store'
import { useOptionsStore } from '@/stores/options-store'
import { useSettingsStore } from '@/stores/settings-store'
import type { AgentId } from '@shared/types/agent'
import { activeStyle, currentProvider, providerRefusal } from './generate'
import { TEXTURE_MODEL } from './texture'
import { isRemoteTextureProvider } from '@shared/ai/remote-providers'

/**
 * "Art director" (B6.9, ADR 0022): the agent CLI the user already has reviews a model from rendered
 * views and corrects it with the ForMax tools. Optional and local: nothing runs without an agent
 * installed and signed in, and everything it changes is one proposal (keep or discard).
 */
const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts)
const opt = <T>(key: string, fallback: T): T => (useOptionsStore.getState().values[`ai.${key}`] as T | undefined) ?? fallback

/** The agent chosen in Settings › Art director, if it is installed and supported; else the first that is. */
async function chooseAgent(): Promise<AgentId | null> {
  if (!useAssistantStore.getState().agents.length) await refreshAgents()
  const agents = useAssistantStore.getState().agents.filter((a) => a.available && a.supported)
  const wanted = useSettingsStore.getState().values.reviewAgent
  return (agents.find((a) => a.id === wanted) ?? agents[0])?.id ?? null
}

/** Null when a session can start; else the notice to show. */
function blocker(): string | null {
  if (!window.formax) return 'project.desktopOnly'
  if (useAssistantStore.getState().running) return 'artDirector.busy'
  if (useAiStore.getState().busy) return 'artDirector.aiBusy'
  return null
}

function startable(): boolean {
  const key = blocker()
  if (key) toast.info(t(key))
  return !key
}

/** Shows the assistant panel, where the session, its tool calls and the proposal appear. */
function showAssistant(): void {
  const layout = useLayoutStore.getState()
  if (!layout.panels.assistant) layout.togglePanel('assistant')
}

/** The chosen texture painter is ready: the local model installed, or the cloud service's key saved. */
async function canTexture(installed: (modelId: string) => boolean): Promise<boolean> {
  const choice = opt<string>('aiTextureModel', TEXTURE_MODEL)
  if (!isRemoteTextureProvider(choice)) return installed(choice === 'hunyuan3d-2paint' ? choice : TEXTURE_MODEL)
  if (!cloudAiEnabled()) return false
  const keys = await window.formax!.ai.keys.status().catch(() => null)
  return keys?.configured.includes(choice) ?? false
}

/** AI › Art director › Review with agent: the selected model. */
export async function reviewSelectionWithAgent(): Promise<void> {
  if (!startable()) return
  const scene = getScene()
  const id = useDocumentStore.getState().selection.activeId
  const target = id ? scene.nodes[id] : undefined
  if (!target) return void toast.info(t('artDirector.selectModel'))
  const agent = await chooseAgent()
  if (!agent) return void toast.info(t('artDirector.noAgent'))

  const mesh = primaryMesh(scene, target.id)
  const models = await window.formax!.ai.models.list()
  const installed = (modelId: string) => models.some((m) => m.info.id === modelId && m.status.state === 'installed')
  const { provider } = currentProvider()
  const canGenerate = provider.capabilities.text && !(await providerRefusal(provider))
  const prompt = aiPromptOf(scene, target.id) ?? (mesh ? aiPromptOf(scene, mesh) : null)
  const hasReference = !!(aiReferenceOf(scene, target.id) ?? (mesh ? aiReferenceOf(scene, mesh) : null))

  showAssistant()
  useAssistantStore.getState().push({ from: 'user', text: t('artDirector.request', { name: target.name }) })
  await runAgentSession(
    agent,
    reviewPrompt({
      nodeId: target.id,
      nodeName: target.name,
      prompt,
      hasReference,
      attempts: useSettingsStore.getState().values.reviewAttempts,
      focus: useSettingsStore.getState().values.reviewFocus as ReviewFocus,
      canGenerate,
      canTexture: await canTexture(installed),
      ...(activeStyle()?.guide?.trim() ? { styleGuide: activeStyle()!.guide! } : {}),
    }),
  )
}

/** AI › Art director › Improve description: the agent rewrites the text box of the AI workspace. */
export async function improvePromptWithAgent(): Promise<void> {
  if (!startable()) return
  const idea = useAiStore.getState().prompt.trim()
  if (!idea) return void toast.info(t('artDirector.needIdea'))
  const agent = await chooseAgent()
  if (!agent) return void toast.info(t('artDirector.noAgent'))
  showAssistant()
  useAssistantStore.getState().push({ from: 'user', text: t('artDirector.improveRequest') })
  await runAgentSession(agent, improvePromptRequest(idea, activeStyle()?.prompt.trim() || null, activeStyle()?.guide ?? null))
}
