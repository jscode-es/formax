/** Frame selection for Render › Sprite sheet (B15.2); pure so it can be tested. */

/** Most frames a sprite sheet renders: past this the sheet gets too big to be useful. */
export const MAX_SPRITE_FRAMES = 256

/** Timeline frames a sprite sheet renders: start..end every `step`, capped at `max`. */
export function spriteFrameList(start: number, end: number, step: number, max = MAX_SPRITE_FRAMES): number[] {
  const s = Math.max(1, Math.round(step) || 1)
  const a = Math.round(Math.min(start, end))
  const b = Math.round(Math.max(start, end))
  const out: number[] = []
  for (let f = a; f <= b && out.length < max; f += s) out.push(f)
  return out
}
