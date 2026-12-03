/**
 * Modes that keep edits outside the document while working (sculpt, ADR 0007) register a flush
 * here. Anything that reads the document as a whole (save, export, agents) calls
 * `flushPendingEdits()` first, so it never sees stale data.
 */
type Flush = () => void

const flushes = new Set<Flush>()

export function registerPendingFlush(flush: Flush): () => void {
  flushes.add(flush)
  return () => flushes.delete(flush)
}

export function flushPendingEdits(): void {
  for (const flush of flushes) flush()
}
