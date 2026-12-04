/**
 * Keeps the assistant conversation between sessions: loaded at boot, saved (debounced)
 * on every change through the file bridge (userData only, no new IPC surface).
 * Not persisted: the running session, agent list and local-model status.
 */
import { useAssistantStore } from '@/stores/assistant-store'
import { parseConversation, serializeConversation } from './conversation-schema'

const FILE = 'assistant-conversation.json'
let saveTimer: ReturnType<typeof setTimeout> | undefined

async function filePath(): Promise<string | null> {
  const api = window.formax
  if (!api) return null
  const { userData } = await api.app.getPaths()
  return `${userData.replace(/[\\/]+$/, '')}/${FILE}`
}

async function save(): Promise<void> {
  try {
    const path = await filePath()
    if (!path) return
    const { messages, engine, llmHistory } = useAssistantStore.getState()
    await window.formax!.fs.writeFile(path, new TextEncoder().encode(serializeConversation({ messages, engine, llmHistory })))
  } catch (err) {
    console.error('[assistant] saving the conversation failed', err)
  }
}

export async function loadConversation(): Promise<void> {
  try {
    const path = await filePath()
    const bytes = path ? await window.formax!.fs.readFileIfExists(path) : null
    const saved = bytes ? parseConversation(JSON.parse(new TextDecoder().decode(bytes))) : null
    if (saved) useAssistantStore.getState().restore(saved)
  } catch (err) {
    console.warn('[assistant] unreadable saved conversation, starting empty', err)
  }
  useAssistantStore.subscribe((s, prev) => {
    if (s.messages === prev.messages && s.engine === prev.engine && s.llmHistory === prev.llmHistory) return
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = undefined
      void save()
    }, 500)
  })
  // Do not lose the last message if the window closes inside the debounce.
  window.addEventListener('beforeunload', () => {
    if (saveTimer === undefined) return
    clearTimeout(saveTimer)
    void save()
  })
}
