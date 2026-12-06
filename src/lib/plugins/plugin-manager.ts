/**
 * Loads plugins at startup (B17.1): asks the main process for the plugin folders, runs each
 * enabled one in its own worker (src/plugins/host) and turns their commands into app commands
 * (`plugin.<id>.<command>`) listed in the command palette. Scene edits made by one command run
 * are one undo step.
 */
import { errorText, log } from '@/lib/logging/logger'
import i18n from '@/i18n'
import { addMeshNode, replaceNodeMesh } from '@/core/commands/scene-commands'
import { meshForPlugin, mergePluginMesh } from '@/plugins/mesh-merge'
import { executeCommand, registerCommand, unregisterCommand } from '@/lib/commands/app-commands'
import { registerPaletteSource } from '@/lib/commands/palette'
import { toast } from '@/lib/notify/toast'
import { getScene, useDocumentStore } from '@/stores/document-store'
import { usePluginStore, type PluginInfo } from '@/stores/plugin-store'
import { useSettingsStore } from '@/stores/settings-store'
import { PluginHost, type PluginBridge, type WorkerLike } from '@/plugins/host'
import type { PluginManifest, PluginPackage } from '@shared/types/plugin'

/** A manifest text in the UI language (plugins may give one string or one per language). */
export function localizedText(value: string | Record<string, string> | undefined, lang = i18n.language): string {
  if (!value) return ''
  if (typeof value === 'string') return value
  return value[lang] ?? value[lang.split('-')[0]!] ?? value.en ?? Object.values(value)[0] ?? ''
}

const commandId = (pluginId: string, command: string) => `plugin.${pluginId}.${command}`

let hosts: { pkg: PluginPackage; host: PluginHost | null }[] = []
let registered: string[] = []
let runSeq = 0

function bridgeFor(manifest: PluginManifest): PluginBridge {
  const doc = () => useDocumentStore.getState()
  return {
    selection: () => [...doc().selection.ids],
    getMesh: (nodeId) => {
      const scene = getScene()
      const node = scene.nodes[nodeId]
      if (!node || node.kind !== 'mesh') return null
      const mesh = scene.meshes[node.meshId]
      return mesh ? meshForPlugin(mesh) : null
    },
    replaceMesh: (nodeId, mesh) => {
      const node = getScene().nodes[nodeId]
      if (!node || node.kind !== 'mesh') return false
      doc().execute(replaceNodeMesh(nodeId, mergePluginMesh(getScene().meshes[node.meshId], mesh)))
      return true
    },
    addMesh: (name, mesh) => {
      const command = addMeshNode(mergePluginMesh(undefined, mesh), name)
      doc().execute(command)
      return command.selectAfter?.[0] ?? ''
    },
    toast: (message, level) => {
      const text = `${localizedText(manifest.name)}: ${message}`
      if (level === 'success') toast.success(text)
      else if (level === 'error') toast.error(text)
      else toast.info(text)
    },
    beginRun: (label) => doc().setGroup({ key: `plugin:${manifest.id}:${++runSeq}`, labelKey: 'history.plugin', labelParams: { name: label } }),
    endRun: () => doc().setGroup(null),
  }
}

function createWorker(source: string): WorkerLike {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  try {
    return new Worker(url, { name: 'formax-plugin' }) as unknown as WorkerLike
  } finally {
    // The worker has fetched its script by the time it starts; the URL is not needed after.
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
}

function publish(errors: { folder: string; error: string }[] = usePluginStore.getState().errors): void {
  const disabled = new Set(useSettingsStore.getState().values.disabledPlugins)
  const enabled = useSettingsStore.getState().values.pluginsEnabled
  const infos: PluginInfo[] = hosts.map(({ pkg, host }) => ({
    manifest: pkg.manifest,
    source: pkg.source,
    trust: pkg.trust,
    ...(pkg.keyId ? { keyId: pkg.keyId } : {}),
    state: host?.error && host.error !== 'stopped' ? 'error' : host && !host.error ? 'running' : 'disabled',
    ...(host?.error && host.error !== 'stopped' ? { error: host.error } : {}),
    commands: host && !host.error ? [...host.commands] : [],
  }))
  for (const info of infos) if (!enabled || disabled.has(info.manifest.id)) info.state = info.state === 'error' ? 'error' : 'disabled'
  usePluginStore.getState().set(infos, errors)
  syncCommands()
}

/** Keeps app commands in step with what the running plugins registered. */
function syncCommands(): void {
  for (const id of registered) unregisterCommand(id)
  registered = []
  for (const { pkg, host } of hosts) {
    if (!host || host.error) continue
    for (const command of host.commands) {
      const id = commandId(pkg.manifest.id, command)
      const title = localizedText(pkg.manifest.contributes.commands.find((c) => c.id === command)?.title) || command
      registerCommand(id, () => {
        const started = Date.now()
        log('info', 'plugin', `${pkg.manifest.id}: running ${command}`)
        host.run(command, title).then(
          () => log('info', 'plugin', `${pkg.manifest.id}: ${command} finished (${Date.now() - started} ms)`),
          (err: unknown) => {
            log('error', 'plugin', `${pkg.manifest.id}: ${command} failed: ${errorText(err)}`)
            toast.error(i18n.t('plugins.runFailed', { name: localizedText(pkg.manifest.name), error: err instanceof Error ? err.message : String(err) }))
            publish()
          },
        )
      })
      registered.push(id)
    }
  }
}

registerPaletteSource(() => {
  const group = i18n.t('plugins.paletteGroup')
  const out: import('@/lib/commands/palette').PaletteEntry[] = []
  for (const { pkg, host } of hosts) {
    if (!host || host.error) continue
    for (const c of pkg.manifest.contributes.commands) {
      if (!host.commands.has(c.id)) continue
      const id = commandId(pkg.manifest.id, c.id)
      out.push({ id: `cmd:${id}`, label: localizedText(c.title), group: `${group} · ${localizedText(pkg.manifest.name)}`, keywords: id, run: () => executeCommand(id) })
    }
  }
  return out
})

function stopAll(): void {
  for (const h of hosts) h.host?.dispose()
  hosts = []
}

/** (Re)loads every plugin: stops the running ones and starts the enabled ones again. */
export async function loadPlugins(): Promise<void> {
  const api = typeof window !== 'undefined' ? window.formax : undefined
  stopAll()
  if (!api?.plugins) return publish([])
  let scan
  try {
    scan = await api.plugins.list()
  } catch (err) {
    console.warn('[plugins] scan failed', err)
    return publish([])
  }
  const { pluginsEnabled, disabledPlugins } = useSettingsStore.getState().values
  const off = new Set(disabledPlugins)
  hosts = scan.plugins.map((pkg) => {
    if (!pluginsEnabled || off.has(pkg.manifest.id) || typeof Worker === 'undefined') return { pkg, host: null }
    try {
      return { pkg, host: new PluginHost(pkg.manifest, pkg.code, bridgeFor(pkg.manifest), createWorker, () => publish()) }
    } catch (err) {
      console.warn(`[plugins] ${pkg.manifest.id} failed to start`, err)
      return { pkg, host: null }
    }
  })
  log('info', 'plugin', `Loaded ${hosts.filter((h) => h.host).length} of ${scan.plugins.length} plugin(s)${scan.errors.length ? `, ${scan.errors.length} with errors` : ''}`)
  publish(scan.errors)
}

/** Turns one plugin on or off (persisted) and reloads. */
export function setPluginEnabled(id: string, enabled: boolean): void {
  const settings = useSettingsStore.getState()
  const next = new Set(settings.values.disabledPlugins)
  if (enabled) next.delete(id)
  else next.add(id)
  settings.set('disabledPlugins', [...next])
  void loadPlugins()
}

export function openPluginsFolder(): void {
  void window.formax?.plugins.openFolder()
}

/**
 * Starts plugins once settings are loaded and whenever the master switch changes.
 * Returns the cleanup (stops every plugin).
 */
export function installPlugins(): () => void {
  let last: boolean | null = null
  const check = () => {
    const { loaded, values } = useSettingsStore.getState()
    if (!loaded || values.pluginsEnabled === last) return
    last = values.pluginsEnabled
    void loadPlugins()
  }
  const unsubscribe = useSettingsStore.subscribe(check)
  check()
  return () => {
    unsubscribe()
    stopAll()
  }
}
