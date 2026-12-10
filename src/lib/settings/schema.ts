/**
 * App settings (Settings dialog). One flat, validated object persisted to userData/settings.json.
 * Unknown or invalid values fall back to the defaults, so old or hand-edited files never break boot.
 */
import { AGENT_DEFAULTS, AGENT_EFFORTS } from '@shared/types/agent'
import { LLM_CHOICES, type LlmChoice } from '@shared/ai/llm-catalog'
import { LANGUAGE_CODES } from '@shared/i18n/languages'
import { z } from 'zod'
import { WORKSPACE_IDS } from '@/workspaces/registry'

export const SHADING_CHOICES = ['points', 'wireframe', 'solid', 'normals', 'uv', 'texture', 'lit'] as const
export const ACCENTS = { violet: '#8b8fff', blue: '#5aa2ff', teal: '#3cc8b4', amber: '#e8a94f', rose: '#f07aa0' } as const

export const settingsSchema = z.object({
  language: z.enum(LANGUAGE_CODES).catch('es'),
  /** 'last' reopens the workspace used when the app was closed (lib/layout/ui-state). */
  startWorkspace: z.enum(['last', ...WORKSPACE_IDS]).catch('last'),
  theme: z.enum(['dark', 'light', 'system']).catch('dark'),
  uiScale: z.enum(['90', '100', '110', '125']).catch('100'),
  accent: z.enum(Object.keys(ACCENTS) as [keyof typeof ACCENTS, ...(keyof typeof ACCENTS)[]]).catch('violet'),
  reduceMotion: z.boolean().catch(false),
  viewportShading: z.enum(SHADING_CHOICES).catch('lit'),
  viewportGrid: z.boolean().catch(true),
  viewportOrthographic: z.boolean().catch(false),
  sculptUndoMb: z.number().int().min(32).max(4096).catch(256),
  sculptHeavyMillions: z.number().min(0.5).max(50).catch(5),
  workers: z.number().int().min(0).max(16).catch(0),
  /** A textured mesh changed (remesh, sculpt, edit, UV): ask in the viewport, or transfer its texture on its own (ADR 0035). */
  textureOnMeshChange: z.enum(['ask', 'transfer']).catch('ask'),
  localLlmAuto: z.boolean().catch(true),
  /** Assistant model tier (ADR 0044): 'auto' picks the one that fits the machine (never Max). */
  localLlmModel: z.enum(LLM_CHOICES as [LlmChoice, ...LlmChoice[]]).catch('auto'),
  /** Art director (Settings › Art director, B6.9): agent, what it reviews and correction rounds (0 = review only). */
  reviewAgent: z.enum(['claude', 'copilot', 'codex']).catch('claude'),
  reviewFocus: z.enum(['all', 'shape', 'texture']).catch('all'),
  reviewAttempts: z.number().int().min(0).max(3).catch(1),
  /** Model and effort per agent CLI ('' = the CLI's own default). */
  // Settings saved before there were defaults have '' here: they get the defaults too.
  claudeModel: z.string().max(80).catch('').transform((v) => v.trim() || AGENT_DEFAULTS.claude.model),
  claudeEffort: z.enum(['', ...AGENT_EFFORTS]).catch('').transform((v) => v || AGENT_DEFAULTS.claude.effort),
  copilotModel: z.string().max(80).catch('').transform((v) => v.trim() || AGENT_DEFAULTS.copilot.model),
  copilotEffort: z.enum(['', ...AGENT_EFFORTS]).catch('').transform((v) => v || AGENT_DEFAULTS.copilot.effort),
  /** Activity log (Help › Activity log): sessions kept and size cap per session (MB). */
  logKeepSessions: z.number().int().min(1).max(50).catch(10),
  logMaxSessionMb: z.number().int().min(1).max(100).catch(5),
  /** Paid cloud AI models (Tripo, Meshy, Rodin) can be chosen and called; off keeps their keys. */
  cloudAiEnabled: z.boolean().catch(true),
  /** OS notification when a long task ends while the app is in the background. */
  systemNotifications: z.boolean().catch(true),
  /** Look for a newer version at startup (CDN, at most once every 24 h; quiet when offline). */
  checkUpdatesOnStart: z.boolean().catch(true),
  /** Welcome steps at startup; the dialog's "do not show again" turns it off. */
  showOnboarding: z.boolean().catch(true),
  /** Run plugins (B17.1); off = none is loaded. */
  pluginsEnabled: z.boolean().catch(true),
  /** Plugin ids turned off one by one. */
  disabledPlugins: z.array(z.string().max(64)).max(256).catch([]),
  /** Shortcut overrides: binding id → keys ('' = disabled). See lib/keymap. */
  keyOverrides: z.record(z.string(), z.string()).catch({}),
})

export type Settings = z.infer<typeof settingsSchema>
export type SettingKey = keyof Settings

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({})

/** Parses anything (file contents, partial objects) into complete, valid settings. */
export function parseSettings(raw: unknown): Settings {
  const obj = raw && typeof raw === 'object' ? raw : {}
  return settingsSchema.parse(obj)
}
