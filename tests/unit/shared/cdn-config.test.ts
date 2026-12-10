import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { RECIPES } from '../../../electron/main/ai/runtime/models'
import { LLM_MODELS, LLM_TIERS, llmFiles } from '@shared/ai/llm-catalog'
import { MODEL_NAMES } from '@shared/ai/model-names'
import type { ManagedModelId } from '@shared/types/ai-models'

// ADR 0047: the app downloads weights only from the CDN, so cdn/models.config.json must publish
// exactly what each recipe needs. A recipe that changes its weights without the config (or the
// other way round) would install a model that cannot run.
interface Folder { path: string; repo?: string; repoType?: string; include?: string[] }
interface ConfigModel { id: string; name: string; version: string; folders: Folder[] }
const config = JSON.parse(readFileSync('cdn/models.config.json', 'utf8')) as { models: ConfigModel[] }

const fromRecipe = (id: ManagedModelId): Folder[] =>
  RECIPES[id].weights.map((w) => {
    const include = [...(w.patterns ?? []), ...w.subfolders.map((s) => `${s}/*`)]
    return {
      path: w.dir ?? w.repo,
      ...(w.dir ? { repo: w.repo } : {}),
      ...(w.repoType ? { repoType: w.repoType } : {}),
      ...(include.length ? { include } : {}),
    }
  })

describe('cdn/models.config.json', () => {
  it('has one entry per recipe, under its CDN id and alias', () => {
    for (const id of Object.keys(RECIPES) as ManagedModelId[]) {
      const entry = config.models.find((m) => m.id === MODEL_NAMES[id].cdnId)
      expect(entry, `${id} (${MODEL_NAMES[id].cdnId}) is not in cdn/models.config.json`).toBeTruthy()
      expect(entry!.name).toBe(MODEL_NAMES[id].alias)
    }
    expect(config.models).toHaveLength(Object.keys(RECIPES).length + LLM_TIERS.length)
  })

  it('publishes the files of every assistant model (GGUF), under its CDN id', () => {
    for (const tier of LLM_TIERS) {
      const m = LLM_MODELS[tier]
      const entry = config.models.find((e) => e.id === m.cdnId)
      expect(entry, `${m.cdnId} is not in cdn/models.config.json`).toBeTruthy()
      expect(entry!.name).toBe(m.alias)
      expect(entry!.folders).toEqual([{ path: m.repo, include: llmFiles(m).map((f) => f.path) }])
    }
  })

  it('publishes exactly the folders and files each recipe downloads', () => {
    for (const id of Object.keys(RECIPES) as ManagedModelId[]) {
      const entry = config.models.find((m) => m.id === MODEL_NAMES[id].cdnId)!
      expect(entry.folders, `${id}: folders differ from its recipe's weights`).toEqual(fromRecipe(id))
    }
  })

  it('only Image Max comes from its origin (the owner does not host it, ADR 0047)', () => {
    const origin = (config.models as (ConfigModel & { source?: string })[]).filter((m) => m.source !== undefined)
    expect(origin.map((m) => [m.id, m.source])).toEqual([['image-max', 'origin']])
  })

  it('uses versions the manifest builder accepts', () => {
    for (const m of config.models) expect(m.version).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
