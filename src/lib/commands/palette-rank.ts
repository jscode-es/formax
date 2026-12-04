/**
 * Ordering of palette results. Pure: no i18n or stores, so it is unit-tested.
 * Empty query → recently used first, then everything in catalogue order.
 * With a query → fuzzy score on the label (group and keywords count less),
 * with a small bonus for recently used entries.
 */
import { fuzzyMatch } from './fuzzy'

export interface RankInput {
  id: string
  label: string
  group: string
  keywords?: string
}

export interface Ranked<T> {
  entry: T
  /** Matched positions in the label, for highlighting. */
  indices: number[]
  recent: boolean
}

export function rankEntries<T extends RankInput>(entries: T[], query: string, recentIds: string[], limit = 60): Ranked<T>[] {
  const recentRank = new Map(recentIds.map((id, i) => [id, i]))
  if (!query.trim()) {
    const recent = recentIds.map((id) => entries.find((e) => e.id === id)).filter((e): e is T => !!e)
    const rest = entries.filter((e) => !recentRank.has(e.id))
    return [...recent, ...rest].slice(0, limit).map((entry) => ({ entry, indices: [], recent: recentRank.has(entry.id) }))
  }
  const scored: { entry: T; indices: number[]; score: number; order: number }[] = []
  entries.forEach((entry, order) => {
    const onLabel = fuzzyMatch(query, entry.label)
    const onRest = onLabel ? null : fuzzyMatch(query, `${entry.label} ${entry.group} ${entry.keywords ?? ''}`)
    if (!onLabel && !onRest) return
    const r = recentRank.get(entry.id)
    const score = (onLabel ? onLabel.score : onRest!.score * 0.5) + (r === undefined ? 0 : 8 - r)
    scored.push({ entry, indices: onLabel?.indices ?? [], score, order })
  })
  scored.sort((a, b) => b.score - a.score || a.order - b.order)
  return scored.slice(0, limit).map(({ entry, indices }) => ({ entry, indices, recent: recentRank.has(entry.id) }))
}
