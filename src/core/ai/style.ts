/**
 * Project styles (B6.7, docs/specs/style-kits.md): what a set of AI models shares so they look
 * like pieces of the same kit. Pure TypeScript: prompt composition and batch planning.
 */

export interface AiStyle {
  id: string
  name: string
  /** Added to every description before the image is drawn (text → image → 3D). */
  prompt: string
  /** Things to avoid, added to the negative prompt. */
  negative: string
  /** fixed = every piece starts from the same seed (more alike); vary = one seed per piece. */
  seedMode: 'fixed' | 'vary'
  seed: number
  /** Height in metres every piece is scaled to (null = keep the generated size). */
  height: number | null
  /**
   * Style guide (long text or a .md/.txt file): too long for the image model, which reads only
   * `prompt`; agents (art director, improve description) follow it in full.
   */
  guide?: string
  /**
   * Style image (phase 3, ADR 0041): a picture whose look (palette, finish, line) every drawn image
   * borrows, not its content. A data URL, already reduced (STYLE_IMAGE_SIDE). Only ForMax Image Lite
   * reads it.
   */
  styleImage?: string
  /** How much of the style image's look to take, 0..1 (default DEFAULT_STYLE_STRENGTH). */
  styleStrength?: number
  createdAt: string
}

/** Longest side the style image is kept at (the adapter's encoder sees 224 px anyway). */
export const STYLE_IMAGE_SIDE = 512
export const DEFAULT_STYLE_STRENGTH = 0.6

/** The style image as bytes for the image model, or null when the style has none (or it is not a data URL). */
export function styleImageBytes(style: AiStyle | null): { mime: string; data: Uint8Array } | null {
  const url = style?.styleImage
  const match = url ? /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(url) : null
  if (!match) return null
  const bin = atob(match[2]!)
  const data = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
  return data.length ? { mime: match[1]!, data } : null
}

/** The style strength, clamped to 0..1. */
export const styleStrength = (style: AiStyle | null): number => Math.min(1, Math.max(0, style?.styleStrength ?? DEFAULT_STYLE_STRENGTH))

/** Longest style guide kept (characters). */
export const MAX_GUIDE_CHARS = 20000

/**
 * A short style text from a guide: its first paragraph without Markdown marks, cut at a word
 * within `max` characters (the image model only reads a short text).
 */
export function guideToPrompt(guide: string, max = 300): string {
  const paragraphs = guide
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) =>
      p
        .split('\n')
        .filter((l) => !/^\s*#/.test(l) && !/^\s*(---|\*\*\*|```)/.test(l))
        .map((l) => l.replace(/^\s*([-*+>]|\d+[.)])\s+/, '').replace(/[*_`~]+/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim())
        .filter(Boolean)
        .join(' '),
    )
    .filter(Boolean)
  const text = (paragraphs[0] ?? '').replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[,;:\s]+$/, '')
}

/** Longest description sent to the image model (its text encoder reads ~256 tokens). */
export const MAX_PROMPT_CHARS = 400

export function createStyle(id: string, name: string, createdAt: string): AiStyle {
  return { id, name, prompt: '', negative: '', seedMode: 'fixed', seed: 42, height: null, createdAt }
}

/** Description + style text, the description first (it is what the piece is). */
export function composePrompt(description: string, style: AiStyle | null): string {
  const parts = [description.trim(), style?.prompt.trim() ?? ''].filter(Boolean)
  return parts.join(', ').slice(0, MAX_PROMPT_CHARS)
}

/** The style's things to avoid, or undefined when there are none. */
export function composeNegative(style: AiStyle | null): string | undefined {
  const text = style?.negative.trim()
  return text ? text.slice(0, MAX_PROMPT_CHARS) : undefined
}

export interface BatchItem {
  /** What the piece is (one line of the list), without the style. */
  description: string
  seed: number
  /** Height for this piece in metres (from "description | 1.5"), else the style's. */
  height: number | null
}

/**
 * Plans a batch from a list (one description per line, optionally "description | height in m")
 * and a number of variants per line. Seeds: with a fixed seed, every line starts from it and its
 * variants count up from there (same seed would give the same result); with "vary", each piece
 * gets its own seed.
 */
export function planBatch(text: string, variants: number, style: AiStyle | null, baseSeed: number): BatchItem[] {
  const count = Math.max(1, Math.min(8, Math.floor(variants) || 1))
  const seed0 = style ? style.seed : baseSeed
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const items: BatchItem[] = []
  lines.forEach((line, li) => {
    const m = /^(.*?)\s*\|\s*(\d+(?:[.,]\d+)?)\s*m?$/i.exec(line)
    const description = (m ? m[1]! : line).trim()
    if (!description) return
    const own = m ? Number(m[2]!.replace(',', '.')) : NaN
    const height = Number.isFinite(own) && own > 0 ? own : (style?.height ?? null)
    for (let v = 0; v < count; v++) {
      const seed = style?.seedMode === 'fixed' ? seed0 + v : seed0 + li * count + v
      items.push({ description, seed, height })
    }
  })
  return items
}

/**
 * Image batch (one model per image): each image is named after its file (without extension) and
 * gets a seed like a batch line with one variant; the style's height applies to all.
 */
export function planImageBatch(fileNames: readonly string[], style: AiStyle | null, baseSeed: number): BatchItem[] {
  const seed0 = style ? style.seed : baseSeed
  return fileNames.map((name, i) => ({
    description: name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || `#${i + 1}`,
    seed: style?.seedMode === 'fixed' ? seed0 : seed0 + i,
    height: style?.height ?? null,
  }))
}

/** Uniform scale that brings a model of `currentHeight` to `target` (1 when either is unknown). */
export function heightScale(currentHeight: number, target: number | null): number {
  if (!target || !(currentHeight > 1e-6)) return 1
  return target / currentHeight
}

/** Gap between pieces placed in a row (fraction of the larger neighbour's width, at least 0.2 m). */
export function rowGap(widthA: number, widthB: number): number {
  return Math.max(0.2, 0.25 * Math.max(widthA, widthB))
}
