// ForMax example plugin (B17.1). Runs in its own worker; `formax` is the whole API.
// See docs/plugins.md.

async function selectedMeshes() {
  const out = []
  for (const id of await formax.scene.selection()) {
    const mesh = await formax.scene.getMesh(id)
    if (mesh) out.push({ id, mesh })
  }
  if (!out.length) await formax.ui.toast('Select a mesh first', 'error')
  return out
}

formax.commands.register('stats', async () => {
  let vertices = 0
  let triangles = 0
  const meshes = await selectedMeshes()
  for (const { mesh } of meshes) {
    vertices += mesh.positions.length / 3
    triangles += mesh.indices.length / 3
  }
  if (meshes.length) await formax.ui.toast(`${meshes.length} mesh(es) · ${vertices.toLocaleString()} vertices · ${triangles.toLocaleString()} triangles`)
})

formax.commands.register('center', async () => {
  for (const { id, mesh } of await selectedMeshes()) {
    const p = mesh.positions
    const min = [Infinity, Infinity, Infinity]
    const max = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (p[i + k] < min[k]) min[k] = p[i + k]
        if (p[i + k] > max[k]) max[k] = p[i + k]
      }
    }
    const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]
    for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) p[i + k] -= c[k]
    await formax.scene.replaceMesh(id, mesh)
  }
})

formax.commands.register('flip', async () => {
  for (const { id, mesh } of await selectedMeshes()) {
    const t = mesh.indices
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i + 1]
      t[i + 1] = t[i + 2]
      t[i + 2] = a
    }
    await formax.scene.replaceMesh(id, mesh)
  }
})
