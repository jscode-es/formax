/** Drag & drop payload types inside the library. */
export const DRAG_ASSET = 'application/x-formax-asset'
export const DRAG_COLLECTION = 'application/x-formax-collection'

/** Dropped assets (several when a multi-selection is dragged: ids separated by new lines) or folder. */
export function readDrop(e: React.DragEvent): { kind: 'asset' | 'collection'; ids: string[] } | null {
  const assets = e.dataTransfer.getData(DRAG_ASSET)
  if (assets) return { kind: 'asset', ids: assets.split('\n').filter(Boolean) }
  const collection = e.dataTransfer.getData(DRAG_COLLECTION)
  if (collection) return { kind: 'collection', ids: [collection] }
  return null
}

export const acceptsDrop = (e: React.DragEvent) =>
  e.dataTransfer.types.includes(DRAG_ASSET) || e.dataTransfer.types.includes(DRAG_COLLECTION)
