import { analyzeImage, framePlan, type PrepIssue, type PrepReport, type RgbaImage } from '@/geometry/raster/image-prep'
import { useOptionsStore } from '@/stores/options-store'

/**
 * Prepares reference images before image → 3D (DOM side of geometry/raster/image-prep):
 * checks them when they are added and frames them (centred, square, margin, background) when
 * they are sent. Removing an opaque background stays with the engines (rembg), which already do it.
 */
const reports = new Map<string, Promise<PrepReport | null>>()

async function decode(data: Uint8Array, mime: string): Promise<ImageBitmap> {
  return createImageBitmap(new Blob([data.slice()], { type: mime }))
}

function pixels(bitmap: ImageBitmap, maxSide: number): RgbaImage {
  const s = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * s))
  const h = Math.max(1, Math.round(bitmap.height * s))
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0, w, h)
  return { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data }
}

/** Quality report of an image (cached by its preview URL). Sizes are those of the original. */
export function imageReport(img: { previewUrl: string; data: Uint8Array; mime: string }): Promise<PrepReport | null> {
  let pending = reports.get(img.previewUrl)
  if (!pending) {
    pending = decode(img.data, img.mime)
      .then((bitmap) => {
        const small = pixels(bitmap, 1024)
        const r = analyzeImage(small)
        const k = bitmap.width / small.width
        const report: PrepReport = {
          ...r,
          width: bitmap.width,
          height: bitmap.height,
          box: r.box && { x: Math.floor(r.box.x * k), y: Math.floor(r.box.y * k), w: Math.ceil(r.box.w * k), h: Math.ceil(r.box.h * k) },
          // The resolution check uses the original size, not the analysis copy.
          issues: [...r.issues.filter((i) => i !== 'lowResolution'), ...(Math.min(bitmap.width, bitmap.height) < 768 ? (['lowResolution'] as PrepIssue[]) : [])],
        }
        bitmap.close()
        return report
      })
      .catch(() => null)
    reports.set(img.previewUrl, pending)
  }
  return pending
}

export type PrepBackground = 'keep' | 'white' | 'gray'

const opt = <T>(k: string, fallback: T): T => (useOptionsStore.getState().values[`ai.${k}`] as T | undefined) ?? fallback

/**
 * The image as it goes to the model: with "Frame the object" on, cropped to the object, centred in
 * a square with a 10 % margin; transparent areas filled with the chosen background. Unchanged when
 * there is nothing to do or the image cannot be read.
 */
export async function prepareForModel(img: { previewUrl: string; data: Uint8Array; mime: string }): Promise<{ mime: string; data: Uint8Array }> {
  const frame = opt('prepFrame', true)
  const background = opt<PrepBackground>('prepBackground', 'keep')
  const report = await imageReport(img)
  if (!report || (!frame && (background === 'keep' || !report.hasAlpha))) return { mime: img.mime, data: img.data }
  try {
    const bitmap = await decode(img.data, img.mime)
    const plan = frame ? framePlan(report) : { source: { x: 0, y: 0, w: bitmap.width, h: bitmap.height }, side: 0, dest: { x: 0, y: 0, w: bitmap.width, h: bitmap.height } }
    const w = frame ? plan.side : bitmap.width
    const h = frame ? plan.side : bitmap.height
    const canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext('2d')!
    // Opaque photos keep their own background around the object, so the engine still removes it cleanly.
    const fill = background === 'white' ? '#ffffff' : background === 'gray' ? '#808080' : report.hasAlpha ? null : `rgb(${report.background.join(',')})`
    if (fill) {
      ctx.fillStyle = fill
      ctx.fillRect(0, 0, w, h)
    }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, plan.source.x, plan.source.y, plan.source.w, plan.source.h, plan.dest.x, plan.dest.y, plan.dest.w, plan.dest.h)
    bitmap.close()
    const blob = await canvas.convertToBlob({ type: 'image/png' })
    return { mime: 'image/png', data: new Uint8Array(await blob.arrayBuffer()) }
  } catch {
    return { mime: img.mime, data: img.data }
  }
}
