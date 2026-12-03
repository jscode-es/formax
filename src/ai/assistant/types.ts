import type { NodeKind } from '@/core/project/types'

/**
 * AI assistant (B6.4). Local-first and hardware-agnostic: the built-in provider
 * analyses the scene and understands commands without any language model.
 * An LLM provider (local or cloud) can implement the same interface later.
 */
export interface SelectedInfo {
  id: string
  kind: NodeKind
  name: string
  triangles?: number
  vertices?: number
  hasUvs?: boolean
  hasTexture?: boolean
  modifiers?: number
  points?: number
  hasColors?: boolean
}

export interface AssistantContext {
  workspace: string
  objects: number
  triangles: number
  points: number
  selection: SelectedInfo | null
  /** Unsaved changes. */
  dirty: boolean
  /** Managed AI models installed for this machine (null = unknown). */
  shapeModelReady: boolean | null
  textureModelReady: boolean | null
}

export interface AssistantAction {
  /** App command id (see src/lib/commands/app-commands.ts). */
  command: string
  labelKey: string
  labelParams?: Record<string, string | number>
}

export interface Suggestion {
  id: string
  level: 'tip' | 'warn'
  titleKey: string
  bodyKey: string
  params?: Record<string, string | number>
  actions: AssistantAction[]
}

export interface AssistantReply {
  /** i18n key of the reply text. */
  textKey: string
  params?: Record<string, string | number>
  actions: AssistantAction[]
}

export interface AssistantProvider {
  readonly id: string
  suggest(ctx: AssistantContext): Suggestion[]
  reply(text: string, ctx: AssistantContext): AssistantReply | Promise<AssistantReply>
}
