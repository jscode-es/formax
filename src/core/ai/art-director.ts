/**
 * "Art director" (B6.9): an agent CLI the user already has (Claude Code, Copilot CLI) reviews a
 * generated model from several rendered views and corrects it with the ForMax tools. Pure logic:
 * which views, where the camera goes, how the contact sheet is laid out and what the agent is told.
 */
import type { Vec3 } from '@/core/project/types'

export const REVIEW_VIEWS = ['front', 'right', 'back', 'left', 'top', 'three_quarter'] as const
export type ReviewView = (typeof REVIEW_VIEWS)[number]

/** Camera direction of each view: yaw around Y from +Z (front), pitch up from the horizon. Degrees. */
export const VIEW_ANGLES: Record<ReviewView, { yaw: number; pitch: number }> = {
  front: { yaw: 0, pitch: 0 },
  right: { yaw: 90, pitch: 0 },
  back: { yaw: 180, pitch: 0 },
  left: { yaw: -90, pitch: 0 },
  // Not exactly 90°: a camera looking straight down has no defined "up".
  top: { yaw: 0, pitch: 89 },
  three_quarter: { yaw: 35, pitch: 25 },
}

/**
 * Perspective camera position that fits a bounding sphere in the view: on the yaw/pitch direction
 * from the centre, at the distance where the sphere fills the vertical field of view with a margin.
 */
export function orbitCamera(center: Vec3, radius: number, fovDeg: number, view: ReviewView, margin = 1.15): Vec3 {
  const { yaw, pitch } = VIEW_ANGLES[view]
  const r = Math.max(radius, 1e-4)
  const half = ((Math.min(Math.max(fovDeg, 5), 120) * Math.PI) / 180) / 2
  const distance = (r * margin) / Math.sin(half)
  const y = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180
  return [
    center[0] + distance * Math.cos(p) * Math.sin(y),
    center[1] + distance * Math.sin(p),
    center[2] + distance * Math.cos(p) * Math.cos(y),
  ]
}

/** Grid of a contact sheet: as square as possible, wider than tall. */
export function sheetLayout(count: number): { cols: number; rows: number } {
  const n = Math.max(1, Math.floor(count))
  const cols = Math.ceil(Math.sqrt(n * 1.5))
  return { cols: Math.min(cols, n), rows: Math.ceil(n / Math.min(cols, n)) }
}

/** Views in the given order without duplicates; empty or unknown → all six. */
export function normalizeViews(views: readonly string[] | undefined): ReviewView[] {
  const valid = (views ?? []).filter((v): v is ReviewView => (REVIEW_VIEWS as readonly string[]).includes(v))
  const unique = [...new Set(valid)]
  return unique.length ? unique : [...REVIEW_VIEWS]
}

export type ReviewFocus = 'all' | 'shape' | 'texture'

export interface ReviewRequest {
  nodeId: string
  nodeName: string
  /** Description the model was generated from (or textured with), if any. */
  prompt: string | null
  /** The model keeps its reference image (get_ai_info returns it). */
  hasReference: boolean
  /** Correction rounds allowed (0 = review only, change nothing). */
  attempts: number
  focus: ReviewFocus
  /** The local text → 3D and texture engines are installed (corrections can regenerate). */
  canGenerate: boolean
  canTexture: boolean
  /** The project style's guide, when it has one (judged too). */
  styleGuide?: string
}

/** The style guide as a quoted block for agent instructions (trimmed to a sane length). */
function guideBlock(guide: string | undefined | null): string {
  const text = guide?.trim()
  return text ? `The project's style guide (follow it):\n"""\n${text.slice(0, 8000)}\n"""` : ''
}

export const MAX_REVIEW_ATTEMPTS = 3

/** Instructions for the agent session. English: agents follow it best; it replies in the user's language. */
export function reviewPrompt(req: ReviewRequest): string {
  const attempts = Math.min(Math.max(Math.floor(req.attempts), 0), MAX_REVIEW_ATTEMPTS)
  const subject = `"${req.nodeName.replace(/"/g, "'")}" (id ${req.nodeId})`
  const checks: string[] = []
  if (req.focus !== 'texture') checks.push('shape: missing or extra parts, broken symmetry, wrong proportions, holes, floating pieces, melted details')
  if (req.focus !== 'shape') checks.push('texture: misaligned or smeared areas, seams, wrong colours versus the description or reference, baked-in lighting')
  const lines = [
    `Act as an art director reviewing the generated 3D model ${subject}.`,
    req.prompt ? `It should match this description: "${req.prompt.replace(/"/g, "'").slice(0, 400)}".` : 'It has no stored description: judge it as a clean, production-ready asset of what it appears to be.',
    `1. Call get_ai_info with id ${req.nodeId}${req.hasReference ? ' (it returns the reference image the model was made from)' : ''}.`,
    `2. Call render_views with ids ["${req.nodeId}"]${req.focus === 'shape' ? ' and mode "clay"' : req.focus === 'texture' ? ' and mode "textured"' : ' and mode "both"'}.`,
    `3. Compare the views with the description${req.hasReference ? ' and the reference' : ''}${req.styleGuide?.trim() ? ' and the style guide below' : ''}. Check ${checks.join('; and ')}.`,
    'Write a short diagnosis: the concrete defects you see, most important first, or say it is fine.',
  ]
  const block = guideBlock(req.styleGuide)
  if (block) lines.push(block)
  if (attempts === 0) {
    lines.push('Do NOT change the scene: this is a review only. End with the diagnosis and what you would fix.')
  } else {
    const fixes: string[] = []
    if (req.focus !== 'texture') {
      fixes.push(
        req.canGenerate
          ? `if the shape is wrong, call generate_model with replace_id "${req.nodeId}" (or the id of the model that replaced it), a sharper prompt and/or another seed`
          : 'the text → 3D engine is not installed: do not regenerate, only use repair_mesh or mesh tools for small defects',
      )
      fixes.push('for holes or broken geometry use analyze_mesh and repair_mesh')
    }
    if (req.focus !== 'shape') {
      fixes.push(
        req.canTexture
          ? 'if the texture is wrong, call texture_model with the id and a clearer description and redraw_reference true'
          : 'the texture engine is not installed: do not retexture',
      )
    }
    lines.push(
      `4. Fix what matters, at most ${attempts} correction round${attempts > 1 ? 's' : ''}: ${fixes.join('; ')}. Generating takes minutes: do not call it more than ${attempts} time${attempts > 1 ? 's' : ''} in total.`,
      '5. After each correction call render_views again and check it improved; if a correction made it worse, say so (the user can discard everything).',
      'Do not rebuild the model by hand with primitives. End with the diagnosis, what you changed and what is still not right.',
    )
  }
  return lines.join('\n')
}

/** Instructions to turn a brief idea into a description for the text → 3D generator. */
export function improvePromptRequest(idea: string, stylePrompt: string | null, styleGuide?: string | null): string {
  const clean = idea.trim().replace(/"/g, "'").slice(0, 600)
  return [
    `Rewrite this brief idea into a description for a text → 3D model generator: "${clean}".`,
    'One object only, as a single English sentence of at most 60 words: what it is, its main parts and shapes, materials and colours, and its style.',
    'No camera, lighting, background or scene words. Do not use negations.',
    stylePrompt ? `The project style is added automatically: "${stylePrompt.replace(/"/g, "'").slice(0, 200)}". Do not repeat it.` : '',
    guideBlock(styleGuide),
    'Call set_generation_prompt with the result (do not edit the scene), then reply with it and one line on what you added.',
  ]
    .filter(Boolean)
    .join('\n')
}
