import { z } from 'zod'
import { PLUGIN_PERMISSIONS } from './plugin'

/**
 * Plugin catalog (B17.1, ADR 0021): a JSON list of plugins that can be installed from
 * Settings › Plugins. Each plugin is its few files (manifest, script, optional signature), each
 * with its SHA-256: the app downloads them from allowed hosts only, checks every hash, then the
 * manifest and the signature (ADR 0018), and only then writes the plugin folder.
 */
export const CATALOG_URL = 'https://raw.githubusercontent.com/jscode-es/formax-plugins/main/catalog.json'

/** Hosts plugin files may come from (the catalog repository on GitHub). */
export const CATALOG_HOSTS = ['raw.githubusercontent.com'] as const

/** Largest catalog and plugin file accepted. */
export const MAX_CATALOG_BYTES = 1024 * 1024
export const MAX_PLUGIN_FILE_BYTES = 2 * 1024 * 1024

const localized = z.union([z.string().min(1).max(200), z.record(z.string(), z.string().min(1).max(200))])

/** A file path inside the plugin folder: plain names and sub-folders, no "..", no absolute paths. */
const safePath = z
  .string()
  .regex(/^[A-Za-z0-9_-][A-Za-z0-9_./-]{0,120}$/)
  .refine((p) => !p.split('/').some((s) => s === '..' || s === '.' || s === ''), 'file must stay inside the plugin folder')

export const catalogFileSchema = z.object({
  path: safePath,
  url: z.string().url().max(500),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().min(1).max(MAX_PLUGIN_FILE_BYTES),
})

export const catalogEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,63}$/),
  name: localized,
  version: z.string().regex(/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/),
  description: localized.optional(),
  author: z.string().max(120).optional(),
  /** What it asks for (the same as its manifest): shown before installing. */
  permissions: z.array(z.enum(PLUGIN_PERMISSIONS)).max(8).default([]),
  homepage: z.string().url().max(500).optional(),
  files: z.array(catalogFileSchema).min(2).max(16),
})

export const pluginCatalogSchema = z.object({
  version: z.literal(1),
  plugins: z.array(catalogEntrySchema).max(500),
})

export type CatalogEntry = z.infer<typeof catalogEntrySchema>
export type PluginCatalog = z.infer<typeof pluginCatalogSchema>

/** What Settings › Plugins gets: the catalog, or why it could not be read (offline, etc.). */
export interface CatalogResult {
  plugins: CatalogEntry[]
  error?: string
}

/** True for an https URL on an allowed host. */
export function allowedFileUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && (CATALOG_HOSTS as readonly string[]).includes(u.hostname) && !u.username && !u.password
  } catch {
    return false
  }
}

/**
 * Checks an entry can be installed: files on allowed hosts, a plugin.json, no repeated paths.
 * Returns the problem, or null when it is fine.
 */
export function entryProblem(entry: CatalogEntry): string | null {
  const paths = entry.files.map((f) => f.path)
  if (new Set(paths).size !== paths.length) return 'repeated file'
  if (!paths.includes('plugin.json')) return 'no plugin.json'
  const bad = entry.files.find((f) => !allowedFileUrl(f.url))
  if (bad) return `file from a host that is not allowed: ${bad.path}`
  return null
}

/** Compares two semver versions (pre-release suffixes sort before the release). */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre] = v.split(/[-+]/, 2)
    return { nums: (core ?? '').split('.').map((n) => Number(n) || 0), pre: pre ?? null }
  }
  const x = parse(a)
  const y = parse(b)
  for (let i = 0; i < 3; i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0)
    if (d) return Math.sign(d)
  }
  if (x.pre === y.pre) return 0
  if (x.pre === null) return 1
  if (y.pre === null) return -1
  return x.pre < y.pre ? -1 : 1
}

export type CatalogStatus = 'available' | 'installed' | 'update' | 'builtin'

/** How a catalog entry relates to what is installed. */
export function catalogStatus(entry: CatalogEntry, installed: { version: string; source: 'builtin' | 'user' } | undefined): CatalogStatus {
  if (!installed) return 'available'
  if (installed.source === 'builtin') return 'builtin'
  return compareVersions(entry.version, installed.version) > 0 ? 'update' : 'installed'
}
