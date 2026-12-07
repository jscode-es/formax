import { parseProject, serializeProject } from '@/core/project/serialization'
import type { Project } from '@/core/project/types'
import type { AiStyle } from '@/core/ai/style'
import type { LibraryAsset, LibraryCollection } from './types'

/**
 * On-disk library (Electron only):
 *   <userData>/library/index.json        assets + collections metadata (thumbnails inline) + AI styles
 *   <userData>/library/assets/<id>.formax  one project file per asset
 */
export interface LibraryIndex {
  version: 1
  assets: LibraryAsset[]
  collections: LibraryCollection[]
  /** AI styles (B6.7), reusable across projects. Absent in indexes written before them. */
  styles?: AiStyle[]
  /** The default folders were added once (absent in older indexes: they get them on next load). */
  defaultsSeeded?: boolean
}

let rootPromise: Promise<string> | null = null
function root(): Promise<string> {
  const api = window.formax
  if (!api) return Promise.reject(new Error('Library storage needs the desktop app'))
  rootPromise ??= api.app.getPaths().then(({ userData }) => `${userData}/library`)
  return rootPromise
}

const assetPath = async (id: string) => `${await root()}/assets/${id}.formax`

export const hasLibraryStorage = () => typeof window !== 'undefined' && !!window.formax

export async function loadIndex(): Promise<LibraryIndex> {
  try {
    const bytes = await window.formax!.fs.readFileIfExists(`${await root()}/index.json`)
    if (!bytes) return { version: 1, assets: [], collections: [], styles: [] } // first run
    const index = JSON.parse(new TextDecoder().decode(bytes)) as LibraryIndex
    return { version: 1, assets: index.assets ?? [], collections: index.collections ?? [], styles: index.styles ?? [], defaultsSeeded: index.defaultsSeeded === true }
  } catch {
    return { version: 1, assets: [], collections: [], styles: [] } // first run
  }
}

export async function saveIndex(index: LibraryIndex): Promise<void> {
  await window.formax!.fs.writeFile(`${await root()}/index.json`, new TextEncoder().encode(JSON.stringify(index)))
}

export async function writeAsset(id: string, project: Project): Promise<void> {
  await window.formax!.fs.writeFile(await assetPath(id), serializeProject(project))
}

export async function readAsset(id: string): Promise<Project> {
  return parseProject(await window.formax!.fs.readFile(await assetPath(id)))
}

export async function deleteAssetFile(id: string): Promise<void> {
  await window.formax!.fs.deleteFile(await assetPath(id))
}
