/** Managed quad remesher (Instant Meshes, B10.2). */
export interface QuadRemeshStatus {
  state: 'missing' | 'installing' | 'ready' | 'error' | 'unsupported'
  error?: string
}

export interface QuadRemeshOptions {
  /** Target face count. */
  faces: number
  /** Pure quads (true) or quad-dominant with some triangles (false). */
  pureQuads: boolean
  /** Dihedral angle to keep as creases (0 = off). */
  creaseDeg: number
  /** Smoothing / reprojection passes. */
  smooth: number
  /** Align to open borders. */
  boundaries: boolean
}
