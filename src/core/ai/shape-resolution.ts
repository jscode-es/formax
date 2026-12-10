/**
 * Output resolution of ForMax Shape Max 2 (TRELLIS.2, ADR 0046) from its option. A select stores
 * strings, and a saved value may come from an older version: anything unknown is the recommended 1024.
 */
export function shapeResolution(value: unknown): 512 | 1024 | 1536 {
  const n = Number(value)
  if (n === 512) return 512
  if (n >= 1536) return 1536
  return 1024
}
