/**
 * Generation notes ("Indicaciones", Spanish or English): what a reference image cannot show,
 * such as its real size or a depth the picture hides. Local models only take the image, so
 * ForMax reads the measurements and proportions itself and scales the model on import. Pure.
 *
 * Understood (case and accents ignored):
 *   sizes         "40 cm de fondo", "1,8 m de alto", "ancho 60 cm", "1 m tall", "depth: 30cm"
 *   three sizes   "60x80x40 cm" = width × height × depth
 *   equal axes    "el fondo igual que el ancho", "tan profundo como ancho", "base cuadrada",
 *                 "depth equal to width", "as deep as wide", "square base"
 *   ratios        "el doble de fondo que de ancho", "twice as deep as wide"
 *   multipliers   "el doble de alto", "la mitad de fondo", "twice as tall", "half as deep"
 * One size scales the whole model (keeps its proportions); with two or three, each axis given
 * gets its own. Axes: width = X, height = Y, depth = Z (the model faces +Z).
 */

export type Axis = 'x' | 'y' | 'z'
export type Size = Record<Axis, number>

export interface ParsedNotes {
  /** Sizes asked for, in metres, in the order they were written. */
  sizes: { axis: Axis; metres: number }[]
  /** axis = factor × of. */
  ratios: { axis: Axis; of: Axis; factor: number }[]
  /** axis × factor. */
  multipliers: { axis: Axis; factor: number }[]
}

const AXIS_WORDS: Record<Axis, string> = {
  x: 'anchura|ancho|ancha|width|wide|largo|larga|length|long',
  y: 'altura|alto|alta|height|tall|high',
  z: 'profundidad|profunda|profundo|fondo|depth|deep',
}
const AXIS = `(${Object.values(AXIS_WORDS).join('|')})`
const NUM = '(\\d+(?:\\.\\d+)?)'
const UNIT = '(milimetros?|millimet(?:er|re)s?|mm|centimetros?|centimet(?:er|re)s?|cm|metros?|met(?:er|re)s?|m)'

function axisOf(word: string): Axis {
  for (const a of ['x', 'y', 'z'] as const) if (new RegExp(`^(?:${AXIS_WORDS[a]})$`).test(word)) return a
  return 'x'
}

function toMetres(value: number, unit: string | undefined, lastUnit: string | null): number {
  const u = unit ?? lastUnit ?? (value > 3 ? 'cm' : 'm')
  if (u.startsWith('mil') || u === 'mm') return value / 1000
  if (u.startsWith('c')) return value / 100
  return value
}

const FACTORS: Record<string, number> = { doble: 2, triple: 3, mitad: 0.5, twice: 2, thrice: 3, half: 0.5 }

export function normalizeNotes(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[×*]/g, 'x')
}

export function parseNotes(text: string): ParsedNotes {
  let s = ` ${normalizeNotes(text)} `
  const out: ParsedNotes = { sizes: [], ratios: [], multipliers: [] }
  // Each phrase is consumed once it is understood, so a later pattern cannot read it again.
  const take = (re: RegExp, fn: (m: RegExpExecArray) => void) => {
    s = s.replace(re, (...args) => {
      fn(args.slice(0, -2) as unknown as RegExpExecArray)
      return ' ; '
    })
  }
  let lastUnit: string | null = null

  take(new RegExp(`${NUM}\\s*x\\s*${NUM}\\s*x\\s*${NUM}\\s*${UNIT}\\b`, 'g'), (m) => {
    const unit = m[4]!
    lastUnit = unit
    ;(['x', 'y', 'z'] as const).forEach((axis, i) => out.sizes.push({ axis, metres: toMetres(Number(m[i + 1]), unit, null) }))
  })
  // Ratios between two axes.
  take(new RegExp(`\\b(?:el |la )?(doble|triple|mitad) de ${AXIS} que (?:de |el |la )*${AXIS}\\b`, 'g'), (m) =>
    out.ratios.push({ axis: axisOf(m[2]!), of: axisOf(m[3]!), factor: FACTORS[m[1]!]! }))
  take(new RegExp(`\\b(twice|thrice|half) as ${AXIS} as (?:it is )?${AXIS}\\b`, 'g'), (m) =>
    out.ratios.push({ axis: axisOf(m[2]!), of: axisOf(m[3]!), factor: FACTORS[m[1]!]! }))
  take(new RegExp(`\\b(?:el |la |the )?${AXIS} (?:es |is )?(?:igual (?:que|a|al)|equal to|equals|the same as|same as|=) (?:el |la |the |a la |al )?${AXIS}\\b`, 'g'), (m) =>
    out.ratios.push({ axis: axisOf(m[1]!), of: axisOf(m[2]!), factor: 1 }))
  take(new RegExp(`\\btan ${AXIS} como (?:de )?${AXIS}\\b`, 'g'), (m) => out.ratios.push({ axis: axisOf(m[1]!), of: axisOf(m[2]!), factor: 1 }))
  take(new RegExp(`\\bas ${AXIS} as (?:it is )?${AXIS}\\b`, 'g'), (m) => out.ratios.push({ axis: axisOf(m[1]!), of: axisOf(m[2]!), factor: 1 }))
  take(/\b(?:base cuadrada|square base|planta cuadrada)\b/g, () => out.ratios.push({ axis: 'z', of: 'x', factor: 1 }))
  // Multipliers of one axis.
  take(new RegExp(`\\b(?:el |la )?(doble|triple|mitad) de ${AXIS}\\b`, 'g'), (m) => out.multipliers.push({ axis: axisOf(m[2]!), factor: FACTORS[m[1]!]! }))
  take(new RegExp(`\\b(twice|thrice|half) as ${AXIS}\\b`, 'g'), (m) => out.multipliers.push({ axis: axisOf(m[2]!), factor: FACTORS[m[1]!]! }))
  // Sizes: "40 cm de fondo", "1 m tall", then "fondo de 40 cm", "depth: 30cm".
  take(new RegExp(`${NUM}\\s*${UNIT}?\\s+(?:de |of |in )?${AXIS}\\b`, 'g'), (m) => {
    if (m[2]) lastUnit = m[2]
    out.sizes.push({ axis: axisOf(m[3]!), metres: toMetres(Number(m[1]), m[2], lastUnit) })
  })
  take(new RegExp(`\\b${AXIS}\\s*(?:de |of |:|=|es de |is )?\\s*${NUM}\\s*${UNIT}?\\b`, 'g'), (m) => {
    if (m[3]) lastUnit = m[3]
    out.sizes.push({ axis: axisOf(m[1]!), metres: toMetres(Number(m[2]), m[3], lastUnit) })
  })
  // The same axis twice: the last value wins, in the order the axes first appeared.
  const seen = new Map<Axis, number>()
  for (const sz of out.sizes) seen.set(sz.axis, sz.metres)
  out.sizes = [...seen].map(([axis, metres]) => ({ axis, metres }))
  return out
}

export const hasNotes = (n: ParsedNotes) => n.sizes.length + n.ratios.length + n.multipliers.length > 0

/**
 * Scale per axis that turns a model of `size` (metres) into what the notes ask. The first size
 * given (height first, if given) scales the whole model; other sizes set their own axis; then the
 * ratios (for axes without a size) and the multipliers. Axes of zero size are left alone.
 */
export function notesScale(size: Size, notes: ParsedNotes): Size {
  const ok = (a: Axis) => size[a] > 1e-6
  const scale: Size = { x: 1, y: 1, z: 1 }
  const given = notes.sizes.filter((s) => ok(s.axis) && s.metres > 0)
  if (given.length) {
    const primary = given.find((s) => s.axis === 'y') ?? given[0]!
    const u = primary.metres / size[primary.axis]
    scale.x = scale.y = scale.z = u
    for (const s of given) scale[s.axis] = s.metres / size[s.axis]
  }
  const sized = new Set(given.map((s) => s.axis))
  for (const r of notes.ratios) {
    if (sized.has(r.axis) || !ok(r.axis) || !ok(r.of)) continue
    scale[r.axis] = (r.factor * size[r.of] * scale[r.of]) / size[r.axis]
  }
  for (const m of notes.multipliers) if (ok(m.axis)) scale[m.axis] *= m.factor
  return scale
}
