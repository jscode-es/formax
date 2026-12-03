/**
 * Serializable point cloud (scans, photogrammetry, AI intermediates). Pure data.
 * Colours are linear 0..1 RGB per point.
 */
export interface PointCloudData {
  /** xyz per point. */
  positions: Float32Array
  /** rgb per point, 0..1. */
  colors?: Float32Array
  /** xyz per point (scanners often provide them; used later for surface reconstruction). */
  normals?: Float32Array
}

export const pointCount = (p: PointCloudData) => p.positions.length / 3

/** Validates array lengths (throws on malformed data). */
export function assertPointCloud(p: PointCloudData): void {
  if (p.positions.length % 3 !== 0) throw new Error('positions must be xyz triplets')
  const n = p.positions.length
  if (p.colors && p.colors.length !== n) throw new Error('colors must match positions')
  if (p.normals && p.normals.length !== n) throw new Error('normals must match positions')
}

/**
 * Parses text point formats (.xyz, .pts, .txt, .csv): one point per line,
 * "x y z [r g b] [nx ny nz]" separated by spaces, tabs, commas or semicolons.
 * Colours 0..255 are normalised. A leading point-count line (.pts) and comments are skipped.
 */
export function parseTextPoints(text: string): PointCloudData {
  const pos: number[] = []
  const col: number[] = []
  let colorsSeen = 0
  let maxColor = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || line.startsWith('//')) continue
    const v = line.split(/[\s,;]+/).map(Number)
    if (v.length < 3 || v.slice(0, 3).some((x) => !Number.isFinite(x))) continue
    pos.push(v[0]!, v[1]!, v[2]!)
    // .pts: x y z intensity r g b  →  colour is the last three of 7 columns.
    const rgb = v.length === 7 ? v.slice(4, 7) : v.length >= 6 ? v.slice(3, 6) : null
    if (rgb && rgb.every(Number.isFinite)) {
      col.push(...rgb)
      colorsSeen++
      maxColor = Math.max(maxColor, ...rgb)
    } else col.push(1, 1, 1)
  }
  if (pos.length === 0) throw new Error('No points found')
  const cloud: PointCloudData = { positions: Float32Array.from(pos) }
  if (colorsSeen === pos.length / 3) {
    const scale = maxColor > 1 ? 1 / 255 : 1
    cloud.colors = Float32Array.from(col, (c) => Math.min(1, Math.max(0, c * scale)))
  }
  return cloud
}
