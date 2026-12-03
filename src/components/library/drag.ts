/** Drag & drop payload types inside the library. */
export const DRAG_ASSET = 'application/x-formax-asset'
export const DRAG_COLLECTION = 'application/x-formax-collection'

export function readDrop(e: React.DragEvent): { kind: 'asset' | 'collection'; id: string } | null {
  const asset = e.dataTransfer.getData(DRAG_ASSET)
  if (asset) return { kind: 'asset', id: asset }
  const collection = e.dataTransfer.getData(DRAG_COLLECTION)
  if (collection) return { kind: 'collection', id: collection }
  return null
}

export const acceptsDrop = (e: React.DragEvent) =>
  e.dataTransfer.types.includes(DRAG_ASSET) || e.dataTransfer.types.includes(DRAG_COLLECTION)
