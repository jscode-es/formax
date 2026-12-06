import { afterEach, describe, expect, it } from 'vitest'
import type { ProviderCapabilities } from '@/ai/providers/registry'
import { coreEvents, type CoreEvents } from '@/core/events/emitter'
import { GenerationPreviewController } from '@/lib/ai/preview-controller'
import { useAiStore } from '@/stores/ai-store'

const hunyuan: ProviderCapabilities = { stages: ['preprocess', 'latent', 'mesh', 'done'], stepProgress: true, intermediatePoints: [] }
const trellis: ProviderCapabilities = { stages: ['structure', 'decode', 'done'], stepProgress: false, intermediatePoints: ['voxels', 'gaussians'] }

function record() {
  const events: CoreEvents['ai:preview'][] = []
  const off = coreEvents.on('ai:preview', (e) => events.push(e))
  return { events, off }
}

afterEach(() => useAiStore.getState().setGeneration(null))

describe('GenerationPreviewController', () => {
  it('starts with the visual cloud; providers with real geometry turn it into points later', () => {
    const a = record()
    new GenerationPreviewController('j', 'Hunyuan', hunyuan).start()
    expect(a.events).toEqual([{ phase: 'start', visual: true }])
    expect(useAiStore.getState().generation?.representation).toBe('visual')
    a.off()

    const b = record()
    const t = new GenerationPreviewController('k', 'TRELLIS', trellis)
    t.start()
    expect(b.events).toEqual([{ phase: 'start', visual: true }])
    expect(useAiStore.getState().generation?.representation).toBe('visual')
    t.handle({ type: 'points', jobId: 'k', source: 'voxels', positions: new Float32Array(3) })
    expect(useAiStore.getState().generation?.representation).toBe('geometry')
    b.off()

    const c = record()
    new GenerationPreviewController('m', 'Paint', hunyuan, { visualParticles: false }).start()
    expect(c.events).toEqual([])
    c.off()
  })

  it('forwards real step progress, never for providers that cannot report it', () => {
    const a = record()
    const c = new GenerationPreviewController('j', 'Hunyuan', hunyuan)
    c.handle({ type: 'stage', jobId: 'j', stage: 'latent', progress: 0.5 })
    expect(a.events).toEqual([{ phase: 'progress', progress: 0.5 }])
    a.off()

    const b = record()
    const t = new GenerationPreviewController('k', 'TRELLIS', trellis)
    t.start()
    t.handle({ type: 'stage', jobId: 'k', stage: 'structure', progress: null })
    expect(b.events).toEqual([{ phase: 'start', visual: true }])
    expect(useAiStore.getState().generation).toMatchObject({ stage: 'structure', progress: null })
    b.off()
  })

  it('ignores events from other jobs and after the end', () => {
    const r = record()
    const c = new GenerationPreviewController('j', 'TRELLIS', trellis)
    c.start()
    c.handle({ type: 'points', jobId: 'other', source: 'voxels', positions: new Float32Array(3) })
    c.handle({ type: 'points', jobId: 'j', source: 'voxels', positions: new Float32Array(3) })
    c.finish(['n1'])
    c.handle({ type: 'points', jobId: 'j', source: 'gaussians', positions: new Float32Array(3) })
    c.end()
    expect(r.events.map((e) => e.phase)).toEqual(['start', 'points', 'finish'])
    expect(useAiStore.getState().generation).toBeNull()
    r.off()
  })
})
