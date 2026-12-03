import { replyTo } from './intents'
import { suggestions } from './rules'
import type { AssistantProvider } from './types'

/** Built-in assistant: works offline on any computer (no language model). */
export const localAssistant: AssistantProvider = {
  id: 'local',
  suggest: suggestions,
  reply: replyTo,
}
