/** How the asset was created. */
export type AssetOrigin = 'ai' | 'modeled' | 'imported'

export interface LibraryAsset {
  id: string
  name: string
  origin: AssetOrigin
  /** Source / main export format, e.g. "glb". */
  format: string
  vertices: number
  triangles: number
  textures: number
  rigged: boolean
  animated: boolean
  createdAt: string
  /** Thumbnail image (data URL or app:// path). Missing → generated placeholder. */
  thumbnail?: string
  /** Prompt used, for AI-generated assets. */
  prompt?: string
  /** Placeholder tint while there is no real thumbnail. */
  tint?: string
  /** Collection (folder) the asset lives in; null = library root. */
  collectionId: string | null
}

/** Folder used to organise the library. Collections can be nested. */
export interface LibraryCollection {
  id: string
  name: string
  parentId: string | null
  color: string
  createdAt: string
}

export const COLLECTION_COLORS = ['#8b8fff', '#6ee7a8', '#f0b35a', '#ef7b7b', '#7ec8ef', '#c98bff'] as const

export type LibrarySort = 'recent' | 'name' | 'triangles'
export type LibraryOriginFilter = 'all' | AssetOrigin
