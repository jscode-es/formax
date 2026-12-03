import type { LibraryAsset, LibraryCollection } from './types'

/**
 * DEMO DATA — only loaded in development so the library grid can be designed
 * before real persistence exists. Remove once assets are stored on disk.
 */
export const DEMO_ASSETS: LibraryAsset[] = [
  { id: 'demo-1', name: 'Guerrero orco', origin: 'ai', format: 'glb', vertices: 18420, triangles: 36210, textures: 4, rigged: true, animated: true, createdAt: '2026-12-03T10:12:00Z', prompt: 'Orc warrior, stylized, game ready', tint: '#6b8f5a', collectionId: 'demo-enemies' },
  { id: 'demo-2', name: 'Cofre medieval', origin: 'ai', format: 'glb', vertices: 4210, triangles: 8020, textures: 3, rigged: false, animated: false, createdAt: '2026-12-02T18:40:00Z', prompt: 'Wooden medieval treasure chest', tint: '#9a7146', collectionId: 'demo-props' },
  { id: 'demo-3', name: 'Silla nórdica', origin: 'modeled', format: 'fbx', vertices: 2130, triangles: 3980, textures: 2, rigged: false, animated: false, createdAt: '2026-12-01T09:05:00Z', tint: '#c7b08a', collectionId: 'demo-props' },
  { id: 'demo-4', name: 'Dron de reparto', origin: 'ai', format: 'glb', vertices: 9870, triangles: 19210, textures: 4, rigged: true, animated: true, createdAt: '2026-11-30T16:22:00Z', prompt: 'Delivery drone, sci-fi, clean', tint: '#5a7fa8', collectionId: null },
  { id: 'demo-5', name: 'Soporte de auriculares', origin: 'modeled', format: 'stl', vertices: 1520, triangles: 3040, textures: 0, rigged: false, animated: false, createdAt: '2026-11-28T12:00:00Z', tint: '#8b8fff', collectionId: 'demo-print' },
  { id: 'demo-6', name: 'Roca musgosa', origin: 'imported', format: 'obj', vertices: 6020, triangles: 12000, textures: 3, rigged: false, animated: false, createdAt: '2026-11-27T20:15:00Z', tint: '#6f7a63', collectionId: null },
  { id: 'demo-7', name: 'Zorro low poly', origin: 'ai', format: 'glb', vertices: 1210, triangles: 2280, textures: 1, rigged: true, animated: false, createdAt: '2026-11-25T08:45:00Z', prompt: 'Low poly fox, flat shading', tint: '#d0804a', collectionId: 'demo-characters' },
  { id: 'demo-8', name: 'Lámpara de escritorio', origin: 'imported', format: 'fbx', vertices: 3340, triangles: 6500, textures: 2, rigged: false, animated: false, createdAt: '2026-11-20T14:30:00Z', tint: '#b9b9c2', collectionId: 'demo-props' },
]

export const DEMO_COLLECTIONS: LibraryCollection[] = [
  { id: 'demo-characters', name: 'Personajes', parentId: null, color: '#8b8fff', icon: 'users', createdAt: '2026-11-20T10:00:00Z' },
  { id: 'demo-enemies', name: 'Enemigos', parentId: 'demo-characters', color: '#ef7b7b', icon: 'skull', createdAt: '2026-11-21T10:00:00Z' },
  { id: 'demo-props', name: 'Props', parentId: null, color: '#f0b35a', icon: 'package', createdAt: '2026-11-20T11:00:00Z' },
  { id: 'demo-print', name: 'Impresión 3D', parentId: null, color: '#6ee7a8', icon: 'printer', createdAt: '2026-11-22T09:00:00Z' },
]
