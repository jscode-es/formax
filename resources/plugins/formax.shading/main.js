// Built-in plugin (B17.1): Modeling › Cleanup › Smooth / Flat shading, written against the same
// `formax` API as any plugin (docs/plugins.md). UVs and vertex colours are kept.

async function selectedMeshes() {
  const out = []
  for (const id of await formax.scene.selection()) {
    const mesh = await formax.scene.getMesh(id)
    if (mesh) out.push({ id, mesh })
  }
  if (!out.length) await formax.ui.toast('Select a mesh first · Selecciona una malla', 'error')
  return out
}

// Smooth: area-weighted normals shared by every vertex at the same position (across UV seams).
function smoothNormals(mesh) {
  const p = mesh.positions, t = mesh.indices
  const n = p.length / 3
  const key = new Map()
  const group = new Uint32Array(n)
  let groups = 0
  for (let i = 0; i < n; i++) {
    const k = `${p[i * 3]},${p[i * 3 + 1]},${p[i * 3 + 2]}`
    let g = key.get(k)
    if (g === undefined) key.set(k, (g = groups++))
    group[i] = g
  }
  const acc = new Float64Array(groups * 3)
  for (let f = 0; f < t.length; f += 3) {
    const a = t[f] * 3, b = t[f + 1] * 3, c = t[f + 2] * 3
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2]
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    for (const v of [t[f], t[f + 1], t[f + 2]]) {
      const g = group[v] * 3
      acc[g] += nx
      acc[g + 1] += ny
      acc[g + 2] += nz
    }
  }
  const normals = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const g = group[i] * 3
    const l = Math.hypot(acc[g], acc[g + 1], acc[g + 2]) || 1
    normals[i * 3] = acc[g] / l
    normals[i * 3 + 1] = acc[g + 1] / l
    normals[i * 3 + 2] = acc[g + 2] / l
  }
  return { ...mesh, normals }
}

// Flat: each triangle gets its own three vertices with the face normal; UVs and colours follow.
function flatNormals(mesh) {
  const p = mesh.positions, t = mesh.indices
  const tri = t.length / 3
  const positions = new Float32Array(tri * 9)
  const normals = new Float32Array(tri * 9)
  const uvs = mesh.uvs ? new Float32Array(tri * 6) : null
  const colors = mesh.colors ? new Float32Array(tri * 9) : null
  for (let f = 0; f < tri; f++) {
    const ids = [t[f * 3], t[f * 3 + 1], t[f * 3 + 2]]
    const [a, b, c] = ids.map((i) => i * 3)
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2]
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1
    nx /= l; ny /= l; nz /= l
    for (let k = 0; k < 3; k++) {
      const src = ids[k], dst = f * 3 + k
      for (let x = 0; x < 3; x++) positions[dst * 3 + x] = p[src * 3 + x]
      normals[dst * 3] = nx; normals[dst * 3 + 1] = ny; normals[dst * 3 + 2] = nz
      if (uvs) { uvs[dst * 2] = mesh.uvs[src * 2]; uvs[dst * 2 + 1] = mesh.uvs[src * 2 + 1] }
      if (colors) for (let x = 0; x < 3; x++) colors[dst * 3 + x] = mesh.colors[src * 3 + x]
    }
  }
  const indices = new Uint32Array(tri * 3)
  for (let i = 0; i < indices.length; i++) indices[i] = i
  return { positions, indices, normals, ...(uvs ? { uvs } : {}), ...(colors ? { colors } : {}) }
}

formax.commands.register('smooth', async () => {
  for (const { id, mesh } of await selectedMeshes()) await formax.scene.replaceMesh(id, smoothNormals(mesh))
})
formax.commands.register('flat', async () => {
  for (const { id, mesh } of await selectedMeshes()) await formax.scene.replaceMesh(id, flatNormals(mesh))
})
