/**
 * Fuzzy matching for the command palette. Pure, no dependencies.
 * Case- and accent-insensitive ("diseno" finds "Diseño"). Every query word must
 * appear in order as a subsequence of the text; matches at word starts and
 * consecutive characters score higher, so "exp" ranks "Exportar" above "Mapa expandido".
 */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

const isBoundary = (text: string, i: number) => i === 0 || /[\s\-_./:·(]/.test(text[i - 1]!)

/** Score of one word against the text, with the indices it matched (or null). */
function matchWord(word: string, text: string): { score: number; indices: number[] } | null {
  // Contiguous match first: best case, prefer one at a word start.
  let at = -1
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
    if (isBoundary(text, i)) {
      at = i
      break
    }
    if (at < 0) at = i
  }
  if (at >= 0) {
    const indices = Array.from({ length: word.length }, (_, k) => at + k)
    return { score: 10 * word.length + (isBoundary(text, at) ? 25 : 0) + (at === 0 ? 10 : 0), indices }
  }
  // Subsequence.
  const indices: number[] = []
  let score = 0
  let from = 0
  for (const ch of word) {
    const i = text.indexOf(ch, from)
    if (i < 0) return null
    const prev = indices[indices.length - 1]
    score += 1 + (isBoundary(text, i) ? 6 : 0) + (prev !== undefined && prev === i - 1 ? 4 : 0)
    indices.push(i)
    from = i + 1
  }
  return { score, indices }
}

export interface FuzzyMatch {
  score: number
  /** Matched character positions in the (original-length) text, sorted. */
  indices: number[]
}

/** null when the text does not match. An empty query matches everything with score 0. */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (!words.length) return { score: 0, indices: [] }
  // NFD may change the length (ñ → n + ~); match on a per-character normalization instead.
  const norm = Array.from(text, (c) => normalize(c)[0] ?? c).join('')
  let score = 0
  const all = new Set<number>()
  for (const w of words) {
    const m = matchWord(w, norm)
    if (!m) return null
    score += m.score
    for (const i of m.indices) all.add(i)
  }
  // Shorter labels win ties ("Exportar" over "Exportar plantilla UV").
  score -= Math.min(norm.length, 60) * 0.1
  return { score, indices: [...all].sort((a, b) => a - b) }
}
