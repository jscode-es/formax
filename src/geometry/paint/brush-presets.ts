/**
 * Brush presets (B8.4): a tip plus how it is laid down (spacing, angle, scatter, jitter,
 * pressure), like Photoshop's brush presets. Selecting one copies its settings into the paint
 * options, where they can be tweaked; the tip itself comes from the preset.
 */

export interface BrushSettings {
  /** Hardness of the round tip (0–1); ignored by image tips. */
  hardness: number
  /** Distance between dabs, as a share of the brush diameter. */
  spacing: number
  /** Tip rotation, degrees. */
  angle: number
  /** Turn the tip along the stroke direction (added to `angle`). */
  followStroke: boolean
  /** Random offset of each dab, as a share of the radius. */
  scatter: number
  /** Random size reduction per dab (0–1). */
  sizeJitter: number
  /** Random rotation per dab, degrees. */
  angleJitter: number
  /** Random opacity reduction per dab (0–1). */
  opacityJitter: number
  /** Pen pressure changes the size (it always changes the opacity). */
  pressureSize: boolean
}

export interface BrushPreset extends BrushSettings {
  id: string
  /** Built-in tip id (geometry/paint/brush-tips), `custom` (own image) or null (round). */
  tip: string | null
  /** Suggested size in screen pixels (kept as is when absent). */
  size?: number
  /** Custom brushes: their own name (built-ins are translated from their id). */
  name?: string
  custom?: boolean
}

const base: BrushSettings = { hardness: 0.5, spacing: 0.1, angle: 0, followStroke: false, scatter: 0, sizeJitter: 0, angleJitter: 0, opacityJitter: 0, pressureSize: false }

export const BUILTIN_BRUSHES: BrushPreset[] = [
  { ...base, id: 'roundHard', tip: null, hardness: 0.95 },
  { ...base, id: 'roundSoft', tip: null, hardness: 0.1 },
  { ...base, id: 'airbrush', tip: 'airbrush', spacing: 0.05 },
  { ...base, id: 'pencil', tip: null, hardness: 1, size: 6, pressureSize: true },
  { ...base, id: 'ink', tip: null, hardness: 0.9, size: 14, spacing: 0.05, pressureSize: true },
  { ...base, id: 'chalk', tip: 'chalk', spacing: 0.15, angleJitter: 180 },
  { ...base, id: 'flat', tip: 'flat', spacing: 0.04, followStroke: true, angle: 90 },
  { ...base, id: 'bristles', tip: 'bristles', spacing: 0.04, followStroke: true },
  { ...base, id: 'fan', tip: 'fan', spacing: 0.08, followStroke: true, angle: 180 },
  { ...base, id: 'square', tip: 'square', spacing: 0.08 },
  { ...base, id: 'splatter', tip: 'splatter', spacing: 0.5, scatter: 0.6, sizeJitter: 0.5, angleJitter: 180 },
  { ...base, id: 'spray', tip: 'spray', spacing: 0.15, angleJitter: 180, opacityJitter: 0.3 },
  { ...base, id: 'stipple', tip: 'stipple', spacing: 0.4, angleJitter: 180, scatter: 0.3 },
  { ...base, id: 'grunge', tip: 'grunge', spacing: 0.3, angleJitter: 180, sizeJitter: 0.3, opacityJitter: 0.4 },
  { ...base, id: 'grass', tip: 'grass', spacing: 0.35, scatter: 0.4, sizeJitter: 0.4, angleJitter: 15 },
  { ...base, id: 'leaf', tip: 'leaf', spacing: 0.6, scatter: 0.7, sizeJitter: 0.5, angleJitter: 180 },
]

export const DEFAULT_BRUSH = 'roundSoft'

/** Settings of a preset, without its id/tip (what goes to the options). */
export function presetSettings(p: BrushPreset): BrushSettings {
  const { hardness, spacing, angle, followStroke, scatter, sizeJitter, angleJitter, opacityJitter, pressureSize } = p
  return { hardness, spacing, angle, followStroke, scatter, sizeJitter, angleJitter, opacityJitter, pressureSize }
}
