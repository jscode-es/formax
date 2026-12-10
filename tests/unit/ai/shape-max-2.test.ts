import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getProvider } from '@/ai/providers/registry'
import { shapeResolution } from '@/core/ai/shape-resolution'
import { aiOptions } from '@/workspaces/ai/options'
import { isFieldShown } from '@/workspaces/options-visibility'
import { MODEL_NAMES } from '@shared/ai/model-names'

// ForMax Shape Max 2 = TRELLIS.2 image → 3D (B19.1, ADR 0046).
const fields = aiOptions.sections.flatMap((s) => s.fields)
const field = (id: string) => fields.find((f) => f.id === id)!
const shown = (id: string, model: string) => isFieldShown(field(id), fields, { 'ai.aiShapeModel': model }, 'ai')

describe('ForMax Shape Max 2', () => {
  it('maps its option to the pipeline resolutions, 1024 when unknown', () => {
    expect(shapeResolution('512')).toBe(512)
    expect(shapeResolution('1024')).toBe(1024)
    expect(shapeResolution('1536')).toBe(1536)
    expect(shapeResolution(2048)).toBe(1536)
    expect(shapeResolution(undefined)).toBe(1024)
    expect(shapeResolution('abc')).toBe(1024)
    expect(shapeResolution('768')).toBe(1024)
  })

  it('is a local image model with textures, single view for now', () => {
    const p = getProvider('trellis2')
    expect(p.kind).toBe('local')
    expect(p.name).toBe(MODEL_NAMES['trellis2-image'].alias)
    expect(p.capabilities).toMatchObject({ image: true, text: false, multiview: false, texture: true })
  })

  it('shows its own resolution and steps, and hides the Hunyuan ones', () => {
    for (const id of ['shapeResolution', 'trellis2Steps']) {
      expect(shown(id, 'trellis2')).toBe(true)
      expect(shown(id, 'hunyuan3d')).toBe(false)
    }
    for (const id of ['steps', 'guidance', 'octree']) {
      expect(shown(id, 'trellis2')).toBe(false)
      expect(shown(id, 'hunyuan3d')).toBe(true)
      expect(shown(id, 'trellis')).toBe(true)
    }
  })
})

describe('model texts in every language', () => {
  const dir = path.resolve(__dirname, '../../../src/i18n/locales')
  const langs = readdirSync(dir)

  it('every managed model has a description, and the new options a label', () => {
    expect(langs.length).toBeGreaterThanOrEqual(13)
    for (const lang of langs) {
      const d = JSON.parse(readFileSync(path.join(dir, lang, 'common.json'), 'utf8')) as {
        aiModels: { descriptions: Record<string, string> }
        options: { fields: Record<string, string>; help: Record<string, string> }
      }
      for (const id of Object.keys(MODEL_NAMES)) expect(d.aiModels.descriptions[id], `${lang}: ${id}`).toBeTruthy()
      for (const id of ['shapeResolution', 'trellis2Steps']) {
        expect(d.options.fields[id], `${lang}: ${id}`).toBeTruthy()
        expect(d.options.help[id], `${lang}: help ${id}`).toBeTruthy()
      }
    }
  })
})
