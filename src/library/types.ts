/** Library an asset or folder belongs to: the open project's, or the general one shared by all (ADR 0037). */
export type LibraryScope = 'project' | 'general'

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
  /** What it holds: a model (default) or a material, stored on a preview sphere. */
  kind?: 'model' | 'material'
  /** Library it is in (set when loaded; materials are always general). Missing = project. */
  scope?: LibraryScope
}

/** Folder used to organise the library. Collections can be nested. */
export interface LibraryCollection {
  id: string
  name: string
  parentId: string | null
  color: string
  /** Icon key (see components/library/collection-icons). Missing = folder. */
  icon?: string
  createdAt: string
  /** Library it is in (set when loaded). Missing = project. */
  scope?: LibraryScope
}

export const COLLECTION_COLORS = [
  '#8b8fff', '#c98bff', '#f08bd0', '#ef7b7b', '#f09a5a', '#f0b35a',
  '#e8d36a', '#a8d86e', '#6ee7a8', '#5ad0c8', '#7ec8ef', '#a3a8b8',
] as const

export type LibrarySort = 'recent' | 'name' | 'triangles'
/** Filter chips of the library: by origin, or only materials. */
export type LibraryOriginFilter = 'all' | AssetOrigin | 'material'
