import { describe, expect, it } from 'vitest'
import { pickImageModel } from '@/lib/ai/image-model'
import { MODEL_NAMES } from '@shared/ai/model-names'
import { IMAGE_MODEL_IDS } from '@shared/types/ai-models'

describe('image model choice', () => {
  it('keeps an explicit choice even when it is not installed', () => {
    expect(pickImageModel('sdxl-image', new Set())).toBe('sdxl-image')
    expect(pickImageModel('hunyuan3d-2mini', new Set(['z-image-turbo']))).toBe('hunyuan3d-2mini')
  })

  it('auto picks the best installed model: Pro, then Lite, then Shape Medium', () => {
    expect(pickImageModel('auto', new Set(['hunyuan3d-2mini', 'sdxl-image', 'z-image-turbo']))).toBe('z-image-turbo')
    expect(pickImageModel('auto', new Set(['hunyuan3d-2mini', 'sdxl-image']))).toBe('sdxl-image')
    expect(pickImageModel(undefined, new Set(['hunyuan3d-2mini']))).toBe('hunyuan3d-2mini')
  })

  it('falls back to Shape Medium when nothing is installed or the choice is unknown', () => {
    expect(pickImageModel('auto', new Set())).toBe('hunyuan3d-2mini')
    expect(pickImageModel('triposg', new Set(['sdxl-image']))).toBe('sdxl-image')
  })

  it('names every image model with a ForMax alias', () => {
    expect(MODEL_NAMES['z-image-turbo'].alias).toBe('ForMax Image Pro')
    expect(MODEL_NAMES['sdxl-image'].alias).toBe('ForMax Image Lite')
    for (const id of IMAGE_MODEL_IDS) expect(MODEL_NAMES[id].cdnId.length).toBeGreaterThan(0)
  })

  it('auto with a style image prefers the model that reads it, when installed', () => {
    expect(pickImageModel(undefined, new Set(['z-image-turbo', 'sdxl-image']), true)).toBe('sdxl-image')
    expect(pickImageModel('auto', new Set(['z-image-turbo']), true)).toBe('z-image-turbo')
    expect(pickImageModel('z-image-turbo', new Set(['sdxl-image']), true)).toBe('z-image-turbo')
  })
})
