import { toast } from '@/lib/notify/toast'
import i18n from '@/i18n'
import { polygonEdges } from '@/geometry/mesh/quads'
import { selectedMeshes } from '@/lib/jobs/mesh-jobs'
import { useOptionsStore } from '@/stores/options-store'

const t = i18n.t.bind(i18n)

/**
 * UV › Export template: the UV layout of the selected mesh as a transparent PNG (white polygon
 * edges, quads without their diagonal) at the texture resolution, to paint over in another app.
 */
export async function exportUvTemplate(): Promise<void> {
  const api = window.formax
  if (!api) return void toast.error(t('project.desktopOnly'))
  const [target] = selectedMeshes()
  if (!target) return void toast.info(t('jobs.selectMesh'))
  const { node, mesh } = target
  const uvs = mesh.uvs
  if (!uvs || uvs.length / 2 !== mesh.positions.length / 3) return void toast.info(t('uv.noUvs'))

  const size = Number(useOptionsStore.getState().values['uv-textures.textureResolution'] ?? 1024) || 1024
  const file = await api.fs.showSaveDialog({
    title: t('uv.saveTemplate'),
    defaultPath: `${node.name} UV.png`,
    filters: [{ name: 'PNG', extensions: ['png'] }],
  })
  if (!file) return

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = Math.max(1, size / 1024)
  ctx.lineCap = 'round'
  const edges = polygonEdges(mesh)
  ctx.beginPath()
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i]!, b = edges[i + 1]!
    // UV origin is bottom-left; the image's is top-left.
    ctx.moveTo(uvs[a * 2]! * size, (1 - uvs[a * 2 + 1]!) * size)
    ctx.lineTo(uvs[b * 2]! * size, (1 - uvs[b * 2 + 1]!) * size)
  }
  ctx.stroke()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) return void toast.error(t('uv.templateFailed'))
  await api.fs.writeFile(file, new Uint8Array(await blob.arrayBuffer()))
  toast.success(t('uv.templateSaved', { name: file.split(/[\\/]/).pop() ?? file }))
}
