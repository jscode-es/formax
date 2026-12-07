/**
 * Image studio prompts (AI › Image): the user's idea plus what makes a picture good input for
 * image → 3D (one whole object, centred, plain background, flat light, a clear silhouette), so
 * nobody has to know the tricks. Pure.
 */
import type { ImageStyle } from '@/stores/ai-store'

const FRAMING: Record<ImageStyle, string> = {
  object: 'single object, entire object visible, centered, three-quarter view, plain white background, soft even studio lighting, no cast shadows, clean silhouette, sharp details, 3D modeling reference',
  front: 'single object, entire object visible, centered, straight front view, orthographic, symmetrical, plain white background, soft even lighting, no cast shadows, clean silhouette, 3D modeling reference',
  turnaround: 'character turnaround sheet, front view, side view and back view side by side, same character, same pose, T-pose, full body, evenly spaced, plain white background, flat even lighting, orthographic, concept art for 3D modeling',
}

const AVOID = 'cropped, cut off, out of frame, multiple objects, busy background, scenery, text, watermark, logo, blurry, dramatic shadows, strong perspective, fisheye'

export function modelingPrompt(idea: string, style: ImageStyle, styleText?: string, styleAvoid?: string): { prompt: string; negative: string } {
  const parts = [idea.trim().replace(/[.,;\s]+$/, ''), styleText?.trim(), FRAMING[style]].filter(Boolean)
  return { prompt: parts.join(', '), negative: [AVOID, styleAvoid?.trim()].filter(Boolean).join(', ') }
}

/** Where each third of a turnaround sheet goes (left to right). */
export const TURNAROUND_VIEWS = ['front', 'left', 'back'] as const
