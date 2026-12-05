/**
 * In-app documentation (Help › Documentation): topics written in Markdown, one set per interface
 * language, and the search over them. Pure TS (no React), so the search is tested on its own.
 */
import type { WorkspaceId } from '@/workspaces/registry'

export type HelpSection = 'start' | 'workspaces' | 'ai' | 'more'

export interface HelpTopic {
  id: string
  section: HelpSection
  title: string
  /** Markdown (the app's own renderer: headings, lists, bold, code, links). */
  body: string
  /** Workspace the topic explains: the dialog offers to go there, and opens on it from that workspace. */
  workspace?: WorkspaceId
}

/** Lower case without accents, so "animacion" finds "Animación". */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/**
 * Topics containing every word of the query (title or body), the ones whose title matches first,
 * otherwise in their original order. An empty query returns them all.
 */
export function searchTopics(topics: readonly HelpTopic[], query: string): HelpTopic[] {
  const words = normalizeText(query).split(/\s+/).filter(Boolean)
  if (!words.length) return [...topics]
  const scored: { topic: HelpTopic; score: number; index: number }[] = []
  topics.forEach((topic, index) => {
    const title = normalizeText(topic.title)
    const text = `${title}\n${normalizeText(topic.body)}`
    if (!words.every((w) => text.includes(w))) return
    scored.push({ topic, score: words.filter((w) => title.includes(w)).length, index })
  })
  return scored.sort((a, b) => b.score - a.score || a.index - b.index).map((s) => s.topic)
}

/** Topic to open the docs on: the one about the active workspace, or the first one. */
export function topicForWorkspace(topics: readonly HelpTopic[], workspace: WorkspaceId | null): HelpTopic | undefined {
  return (workspace && topics.find((t) => t.workspace === workspace)) || topics[0]
}
