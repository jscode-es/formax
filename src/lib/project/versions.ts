import { parseProject, serializeProject } from '@/core/project/serialization'
import type { Project } from '@/core/project/types'

/**
 * Project version history (Electron only):
 *   <userData>/versions/<projectId>/index.json   list of versions (newest first)
 *   <userData>/versions/<projectId>/<id>.formax  one snapshot per save
 */
export interface ProjectVersion {
  id: string
  savedAt: string
  name: string
  triangles: number
}

export const MAX_VERSIONS = 20

async function dir(projectId: string): Promise<string> {
  const { userData } = await window.formax!.app.getPaths()
  return `${userData}/versions/${projectId}`
}

export async function listVersions(projectId: string): Promise<ProjectVersion[]> {
  if (!window.formax) return []
  try {
    const bytes = await window.formax.fs.readFileIfExists(`${await dir(projectId)}/index.json`)
    if (!bytes) return [] // no versions yet
    return JSON.parse(new TextDecoder().decode(bytes)) as ProjectVersion[]
  } catch {
    return []
  }
}

/** Stores a snapshot of the project and trims old ones. */
export async function recordVersion(project: Project, triangles: number): Promise<void> {
  const api = window.formax
  if (!api) return
  const base = await dir(project.id)
  const version: ProjectVersion = {
    id: `v${Date.now().toString(36)}`,
    savedAt: new Date().toISOString(),
    name: project.name,
    triangles,
  }
  await api.fs.writeFile(`${base}/${version.id}.formax`, serializeProject(project))
  const all = [version, ...(await listVersions(project.id))]
  const keep = all.slice(0, MAX_VERSIONS)
  for (const old of all.slice(MAX_VERSIONS)) await api.fs.deleteFile(`${base}/${old.id}.formax`).catch(() => {})
  await api.fs.writeFile(`${base}/index.json`, new TextEncoder().encode(JSON.stringify(keep)))
}

export async function readVersion(projectId: string, versionId: string): Promise<Project> {
  return parseProject(await window.formax!.fs.readFile(`${await dir(projectId)}/${versionId}.formax`))
}
