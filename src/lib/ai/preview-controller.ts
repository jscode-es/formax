import type { ProviderCapabilities } from '@/ai/providers/registry'
import { coreEvents } from '@/core/events/emitter'
import { useAiStore } from '@/stores/ai-store'
import type { GenerationEvent } from '@shared/ai/engine-protocol'

/**
 * Bridges generation events (from the managed engine) to the viewport preview
 * and the status overlay. It never fabricates progress: the visual cloud only
 * moves when the provider reports a real step fraction.
 */
export class GenerationPreviewController {
  private ended = false
  private hasGeometry = false

  constructor(
    private readonly jobId: string,
    private readonly provider: string,
    private readonly caps: ProviderCapabilities,
    /** Decorative particles while nothing real is streamed (off for jobs on an existing model). */
    private readonly options: { visualParticles?: boolean } = {},
  ) {}

  start(): void {
    const visual = this.caps.intermediatePoints.length === 0 && this.options.visualParticles !== false
    useAiStore.getState().setGeneration({ jobId: this.jobId, provider: this.provider, stage: null, progress: null, representation: visual ? 'visual' : 'geometry', startedAt: Date.now() })
    // Providers with real intermediate geometry start empty and fill in when data arrives.
    if (visual) coreEvents.emit('ai:preview', { phase: 'start', visual: true })
  }

  handle(event: GenerationEvent): void {
    if (this.ended || event.jobId !== this.jobId) return
    if (event.type === 'stage') {
      useAiStore.getState().patchGeneration({ stage: event.stage, progress: event.progress })
      // Only steps with real fractions drive the visual cloud.
      if (this.caps.stepProgress) coreEvents.emit('ai:preview', { phase: 'progress', progress: event.progress })
      return
    }
    if (event.type === 'image') return // the reference image is kept by the caller (generate.ts)
    // Real points (voxels / gaussians / surface samples).
    if (!this.hasGeometry) {
      this.hasGeometry = true
      useAiStore.getState().patchGeneration({ representation: 'geometry' })
    }
    coreEvents.emit('ai:preview', { phase: 'points', positions: event.positions, ...(event.colors ? { colors: event.colors } : {}) })
  }

  /** The model was imported: the cloud flows onto it and fades out. */
  finish(nodeIds: readonly string[]): void {
    if (this.ended) return
    this.ended = true
    useAiStore.getState().setGeneration(null)
    coreEvents.emit('ai:preview', { phase: 'finish', nodeIds })
  }

  /** Cancelled or failed: remove everything immediately. */
  end(): void {
    if (this.ended) return
    this.ended = true
    useAiStore.getState().setGeneration(null)
    coreEvents.emit('ai:preview', { phase: 'end' })
  }
}
