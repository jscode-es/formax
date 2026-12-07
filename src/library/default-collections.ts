import type { LibraryCollection } from './types'

/** Folders a new library starts with, to help organise from the first asset (names in i18n `library.defaults.<key>`). */
export const DEFAULT_COLLECTIONS = [
  { key: 'characters', icon: 'users', color: '#8b8fff' },
  { key: 'props', icon: 'package', color: '#f0b35a' },
  { key: 'environments', icon: 'mountain', color: '#6ec8f0' },
  { key: 'vehicles', icon: 'car', color: '#ef7b7b' },
  { key: 'print', icon: 'printer', color: '#6ee7a8' },
] as const

export type DefaultCollectionKey = (typeof DEFAULT_COLLECTIONS)[number]['key']

/**
 * Adds the default folders once: skipped when already done (the user may have deleted them)
 * and, one by one, when a root folder with that name already exists (any letter case).
 */
export function withDefaultCollections(
  collections: LibraryCollection[],
  alreadySeeded: boolean,
  nameOf: (key: DefaultCollectionKey) => string,
  makeId: () => string,
  now: string,
): LibraryCollection[] {
  if (alreadySeeded) return collections
  const taken = new Set(collections.filter((c) => c.parentId === null).map((c) => c.name.trim().toLocaleLowerCase()))
  const added = DEFAULT_COLLECTIONS.filter((d) => !taken.has(nameOf(d.key).trim().toLocaleLowerCase())).map((d) => ({
    id: makeId(),
    name: nameOf(d.key),
    parentId: null,
    color: d.color,
    icon: d.icon,
    createdAt: now,
  }))
  return [...collections, ...added]
}
