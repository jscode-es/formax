/**
 * What a painted channel starts from and what it writes back (B8.2). Pure, so it is tested:
 * the buffer bakes in the material factor (base color, roughness…), and the commit sets that
 * factor to neutral, so starting to paint never changes how the object looks.
 */
import type { PbrMaterial } from '@/core/project/types'

export type PaintChannel = 'albedo' | 'roughness' | 'metallic' | 'emission'
export const PAINT_CHANNELS: PaintChannel[] = ['albedo', 'roughness', 'metallic', 'emission']

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Initial texels: the existing map (if any) times the material factor, or the factor alone. */
export function initialTexels(material: PbrMaterial, channel: PaintChannel, size: { width: number; height: number }, map?: Uint8ClampedArray): Uint8ClampedArray {
  const n = size.width * size.height
  const out = new Uint8ClampedArray(n * 4)
  const color = channel === 'albedo' ? rgb(material.baseColor) : channel === 'emission' ? rgb(material.emissive) : null
  // three reads roughness from G and metalness from B; painted maps store the value in RGB.
  const scalar = channel === 'roughness' ? material.roughness : channel === 'metallic' ? material.metallic : 0
  const src = channel === 'roughness' ? 1 : 2
  for (let i = 0; i < n; i++) {
    if (color) {
      for (let c = 0; c < 3; c++) out[i * 4 + c] = map ? (map[i * 4 + c]! * color[c]!) / 255 : color[c]!
    } else {
      const v = map ? map[i * 4 + src]! * scalar : scalar * 255
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v
    }
    out[i * 4 + 3] = 255
  }
  return out
}

/** Material values written with the painted map (the factor becomes neutral). */
export function commitPatch(material: PbrMaterial, channel: PaintChannel): Partial<Omit<PbrMaterial, 'id' | 'maps'>> {
  switch (channel) {
    case 'albedo':
      return { baseColor: '#ffffff' }
    case 'roughness':
      return { roughness: 1 }
    case 'metallic':
      return { metallic: 1 }
    case 'emission':
      return { emissive: '#ffffff', emissiveIntensity: Math.max(1, material.emissiveIntensity) }
  }
}
