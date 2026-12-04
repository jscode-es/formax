/**
 * Texel buffers for painting (B8.2): decode a document texture to RGBA at a given size,
 * and encode RGBA back to PNG bytes. Encoding is synchronous (canvas.toDataURL) on
 * purpose: pending edits are flushed synchronously before save/export.
 */
import type { TextureAsset } from '@/core/project/types'

export async function decodeTexture(asset: TextureAsset): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const bitmap = await createImageBitmap(new Blob([asset.data.slice()], { type: asset.mime }), { imageOrientation: 'none', premultiplyAlpha: 'none' })
  try {
    const width = Math.min(4096, bitmap.width)
    const height = Math.min(4096, bitmap.height)
    const canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(bitmap, 0, 0, width, height)
    return { data: ctx.getImageData(0, 0, width, height).data, width, height }
  } finally {
    bitmap.close()
  }
}

export function encodePng(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
  const b64 = canvas.toDataURL('image/png').split(',')[1] ?? ''
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export const hexToRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace('#', '').padEnd(6, '0').slice(0, 6), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export const rgbToHex = (c: readonly number[]): string => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
