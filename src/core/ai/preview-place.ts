/**
 * Where the generation preview's points go: the same place and size the finished model will get
 * (see placeContent: resting on the grid, scaled to the style's height, at the row's x), so the
 * early shape grows where the model will appear instead of at the origin. Pure TS.
 */
export interface PreviewPlacement {
  /** Target height in metres (project style), or null to keep the model's own size. */
  height: number | null
  /** Left edge of the model's row place, or null to keep it centred on x. */
  minX: number | null
}

/** Points (x, y, z, x, y, z…) moved and scaled like placeContent moves the imported model. */
export function placePreviewPoints(positions: Float32Array, place: PreviewPlacement): Float32Array {
  const n = Math.floor(positions.length / 3)
  if (n === 0) return positions
  let minX = Infinity, minY = Infinity, maxY = -Infinity
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3]!, y = positions[i * 3 + 1]!
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const h = maxY - minY
  const s = place.height && h > 1e-6 ? place.height / h : 1
  const dx = place.minX === null ? 0 : place.minX - minX * s
  const dy = -minY * s
  const out = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    out[i * 3] = positions[i * 3]! * s + dx
    out[i * 3 + 1] = positions[i * 3 + 1]! * s + dy
    out[i * 3 + 2] = positions[i * 3 + 2]! * s
  }
  return out
}
