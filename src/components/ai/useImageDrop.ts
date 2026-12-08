'use client'

import { useRef, useState, type DragEvent } from 'react'
import { toast } from '@/lib/notify/toast'
import i18n from '@/i18n'
import { imageMime } from '@/lib/ai/image-mime'
import { useAiStore, type ReferenceImage } from '@/stores/ai-store'

/** Drag type of an image dragged from the image studio's gallery (its index there). */
export const GALLERY_DRAG_TYPE = 'application/x-formax-gallery-image'

const carriesImages = (e: DragEvent) => Array.from(e.dataTransfer.types).some((t) => t === 'Files' || t === GALLERY_DRAG_TYPE)

/** Images dropped from the system (files) or from the gallery, in order. */
async function droppedImages(e: DragEvent): Promise<ReferenceImage[]> {
  const fromGallery = e.dataTransfer.getData(GALLERY_DRAG_TYPE)
  if (fromGallery) {
    const img = useAiStore.getState().gallery[Number(fromGallery)]
    return img ? [{ ...img, previewUrl: URL.createObjectURL(new Blob([img.data.slice()], { type: img.mime })) }] : []
  }
  const files = Array.from(e.dataTransfer.files)
  const out: ReferenceImage[] = []
  let skipped = 0
  for (const file of files) {
    const mime = imageMime(file.name, file.type)
    if (!mime) {
      skipped++
      continue
    }
    const data = new Uint8Array(await file.arrayBuffer())
    out.push({ name: file.name, mime, data, previewUrl: URL.createObjectURL(new Blob([data.slice()], { type: mime })) })
  }
  if (skipped) toast.info(i18n.t('ai.dropSkipped', { n: skipped }))
  return out
}

/**
 * Drop target for reference images: files dragged from a folder (PNG, JPG, WebP) or an image of
 * the studio's gallery. `onImages` gets them in order; `dragging` lights the target up.
 */
export function useImageDrop(onImages: (images: ReferenceImage[]) => void) {
  const [dragging, setDragging] = useState(false)
  // dragenter/dragleave also fire for the target's children: count them.
  const depth = useRef(0)
  const handlers = {
    onDragEnter: (e: DragEvent) => {
      if (!carriesImages(e)) return
      e.preventDefault()
      depth.current++
      setDragging(true)
    },
    onDragOver: (e: DragEvent) => {
      if (!carriesImages(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (e: DragEvent) => {
      if (!carriesImages(e)) return
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setDragging(false)
    },
    onDrop: (e: DragEvent) => {
      if (!carriesImages(e)) return
      e.preventDefault()
      e.stopPropagation()
      depth.current = 0
      setDragging(false)
      void droppedImages(e).then((images) => images.length && onImages(images))
    },
  }
  return { dragging, handlers }
}
