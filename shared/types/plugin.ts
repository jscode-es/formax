import { z } from 'zod'

/**
 * Plugin manifest (B17.1): `plugin.json` next to the plugin's script. Plugins run in a sandboxed
 * worker and reach the scene only through the permissions they declare.
 */
export const PLUGIN_PERMISSIONS = ['scene:read', 'scene:write'] as const
export type PluginPermission = (typeof PLUGIN_PERMISSIONS)[number]

const localized = z.union([z.string().min(1).max(120), z.record(z.string(), z.string().min(1).max(120))])

export const pluginManifestSchema = z.object({
  /** Reverse-domain or kebab-case id, unique. */
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,63}$/),
  name: localized,
  version: z.string().regex(/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/),
  description: localized.optional(),
  author: z.string().max(120).optional(),
  /** Script relative to the plugin folder (no "..", no absolute paths). */
  main: z.string().regex(/^[A-Za-z0-9_./-]+\.js$/).refine((p) => !p.split('/').includes('..') && !p.startsWith('/'), 'main must stay inside the plugin folder'),
  permissions: z.array(z.enum(PLUGIN_PERMISSIONS)).max(8).default([]),
  contributes: z
    .object({
      commands: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,48}$/), title: localized })).max(64).default([]),
    })
    .default({ commands: [] }),
})

export type PluginManifest = z.infer<typeof pluginManifestSchema>

/** What the main process hands the renderer for each plugin found. */
export interface PluginPackage {
  manifest: PluginManifest
  source: 'builtin' | 'user'
  /** The plugin's script (read by the main process, run in a worker by the renderer). */
  code: string
  /** Signature check (ADR 0018): shipped with the app, signed by a trusted key, by an unknown key, or unsigned. */
  trust: 'builtin' | 'signed' | 'untrusted' | 'unsigned'
  /** Publisher key of a signed plugin. */
  keyId?: string
}

/** A plugin folder that could not be loaded. */
export interface PluginLoadError {
  folder: string
  error: string
}

export interface PluginScan {
  plugins: PluginPackage[]
  errors: PluginLoadError[]
}
