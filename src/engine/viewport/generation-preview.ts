import * as THREE from 'three'
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js'

/** Hard cap so a huge voxel/gaussian payload can never stall the viewport. */
export const MAX_PREVIEW_POINTS = 200_000
const VISUAL_POINTS = 6_000
const MORPH_SECONDS = 0.9
const FADE_SECONDS = 0.8

/**
 * What the points on screen represent:
 *  - `visual`   decorative particles (provider sends no geometry). Their motion
 *               is driven only by real progress; they never pretend to be the model.
 *  - `geometry` real intermediate data from the model (voxels / gaussians) or
 *               samples of the final mesh surface.
 */
export type PreviewRepresentation = 'visual' | 'geometry'

const vertexShader = /* glsl */ `
  attribute vec3 aFrom;
  attribute float aSeed;
  attribute vec3 color;
  uniform float uMorph;
  uniform float uTime;
  uniform float uSize;
  uniform float uPixel;
  uniform float uVisual;
  varying vec3 vColor;
  varying float vSeed;
  void main() {
    // Small per-point stagger so the cloud flows instead of snapping.
    float t = clamp((uMorph - aSeed * 0.25) / 0.75, 0.0, 1.0);
    t = t * t * (3.0 - 2.0 * t);
    vec3 p = mix(aFrom, position, t);
    if (uVisual > 0.5) {
      float a = uTime * (0.15 + aSeed * 0.35);
      float c = cos(a), s = sin(a);
      p.xz = mat2(c, -s, s, c) * p.xz;
      p += 0.015 * vec3(sin(uTime * 1.7 + aSeed * 40.0), cos(uTime * 1.3 + aSeed * 31.0), sin(uTime * 1.1 + aSeed * 17.0));
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPixel / max(0.001, -mv.z);
    vColor = color;
    vSeed = aSeed;
  }
`

const fragmentShader = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vSeed;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d);
    if (r > 0.25) discard;
    float a = smoothstep(0.25, 0.05, r) * uOpacity;
    gl_FragColor = vec4(vColor, a);
  }
`

/**
 * Progressive generation preview: one GPU point layer inside the existing
 * viewport (no second engine). All animation is uniform-driven; CPU work only
 * happens when new data arrives.
 */
export class GenerationPreview {
  readonly points: THREE.Points
  private readonly geometry = new THREE.BufferGeometry()
  private readonly material: THREE.ShaderMaterial
  private readonly from = new Float32Array(MAX_PREVIEW_POINTS * 3)
  private readonly to = new Float32Array(MAX_PREVIEW_POINTS * 3)
  private readonly colors = new Float32Array(MAX_PREVIEW_POINTS * 3)
  private readonly seeds = new Float32Array(MAX_PREVIEW_POINTS)
  private count = 0
  private morphDriver: 'progress' | 'tween' = 'tween'
  private fading = false
  private onFaded: (() => void) | null = null
  private tint = new THREE.Color(0x8b8fff) // --accent
  representation: PreviewRepresentation = 'visual'

  constructor(parent: THREE.Object3D) {
    for (let i = 0; i < MAX_PREVIEW_POINTS; i++) this.seeds[i] = Math.random()
    const attr = (arr: Float32Array, size: number) => new THREE.BufferAttribute(arr, size).setUsage(THREE.DynamicDrawUsage)
    this.geometry.setAttribute('position', attr(this.to, 3))
    this.geometry.setAttribute('aFrom', attr(this.from, 3))
    this.geometry.setAttribute('color', attr(this.colors, 3))
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds, 1))
    this.geometry.setDrawRange(0, 0)
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3)
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMorph: { value: 1 },
        uTime: { value: 0 },
        uSize: { value: 0.025 },
        uPixel: { value: 600 },
        uOpacity: { value: 0 },
        uVisual: { value: 0 },
      },
    })
    this.points = new THREE.Points(this.geometry, this.material)
    this.points.frustumCulled = false
    this.points.visible = false
    this.points.renderOrder = 10
    this.points.userData.formaxHelper = true
    parent.add(this.points)
  }

  get active(): boolean {
    return this.points.visible
  }

  setTint(hex: number): void {
    this.tint.setHex(hex)
  }

  /** Viewport height in px — keeps point size stable across resolutions. */
  setPixelScale(heightPx: number): void {
    this.material.uniforms.uPixel!.value = heightPx
  }

  /** Starts a visual-only cloud (no geometry from the provider). */
  startVisual(): void {
    this.representation = 'visual'
    this.fading = false
    this.onFaded = null
    const n = VISUAL_POINTS
    for (let i = 0; i < n; i++) {
      // Dispersed shell → compact volume around the spot where the model appears.
      const dir = randomDirection()
      const outer = 1.4 + Math.random() * 0.6
      const inner = Math.cbrt(Math.random()) * 0.7
      // Centred on the origin, where the generated GLB is imported.
      this.from.set([dir.x * outer, dir.y * outer, dir.z * outer], i * 3)
      this.to.set([dir.x * inner, dir.y * inner * 0.9, dir.z * inner], i * 3)
      const k = 0.65 + Math.random() * 0.35
      this.colors.set([this.tint.r * k, this.tint.g * k, this.tint.b * k], i * 3)
    }
    this.count = n
    this.flush()
    this.morphDriver = 'progress'
    this.u('uMorph', 0)
    this.u('uVisual', 1)
    this.u('uSize', 0.022)
    this.u('uOpacity', 0)
    this.points.visible = true
  }

  /**
   * Real progress (0..1) or null when the provider cannot report it. With null
   * the cloud keeps its last state — nothing is extrapolated.
   */
  setProgress(progress: number | null): void {
    if (progress == null || this.representation !== 'visual' || this.morphDriver !== 'progress') return
    this.u('uMorph', Math.min(1, Math.max(0, progress)))
  }

  /** Real intermediate geometry. Points flow from the current cloud into it. */
  setPoints(positions: Float32Array, colors?: Float32Array, transform?: (p: THREE.Vector3) => void): void {
    const n = Math.min(MAX_PREVIEW_POINTS, Math.floor(positions.length / 3))
    if (n === 0) return
    const stride = positions.length / 3 > MAX_PREVIEW_POINTS ? positions.length / 3 / n : 1
    this.captureCurrent(n)
    const v = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const src = Math.floor(i * stride) * 3
      v.set(positions[src]!, positions[src + 1]!, positions[src + 2]!)
      transform?.(v)
      this.to.set([v.x, v.y, v.z], i * 3)
      if (colors) this.colors.set([colors[src]!, colors[src + 1]!, colors[src + 2]!], i * 3)
      else {
        const k = 0.75 + 0.25 * this.seeds[i]!
        this.colors.set([this.tint.r * k, this.tint.g * k, this.tint.b * k], i * 3)
      }
    }
    this.count = n
    this.representation = 'geometry'
    this.beginTween()
    this.u('uVisual', 0)
    this.u('uSize', n > 50_000 ? 0.012 : 0.018)
    this.points.visible = true
  }

  /** Flows the cloud onto the surface of the final objects, then fades out. */
  toSurface(objects: readonly THREE.Object3D[], done?: () => void): void {
    const meshes: THREE.Mesh[] = []
    for (const o of objects) {
      o.updateWorldMatrix(true, true)
      o.traverse((c) => {
        if (c instanceof THREE.Mesh && c.geometry.getAttribute('position')) meshes.push(c)
      })
    }
    if (!meshes.length || !this.points.visible) {
      this.fadeOut(done)
      return
    }
    const n = Math.max(this.count, 4000)
    const areas = meshes.map((m) => (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3)
    const total = areas.reduce((a, b) => a + b, 0) || 1
    this.captureCurrent(n)
    const p = new THREE.Vector3()
    const c = new THREE.Color()
    let i = 0
    meshes.forEach((mesh, mi) => {
      const share = mi === meshes.length - 1 ? n - i : Math.round((areas[mi]! / total) * n)
      const sampler = new MeshSurfaceSampler(mesh).build()
      const hasColor = !!mesh.geometry.getAttribute('color')
      for (let k = 0; k < share && i < n; k++, i++) {
        if (hasColor) sampler.sample(p, undefined, c)
        else sampler.sample(p)
        p.applyMatrix4(mesh.matrixWorld)
        this.to.set([p.x, p.y, p.z], i * 3)
        if (hasColor) this.colors.set([c.r, c.g, c.b], i * 3)
      }
    })
    this.count = n
    this.representation = 'geometry'
    this.beginTween()
    this.u('uVisual', 0)
    this.onFaded = done ?? null
    // Fade once the points have landed on the surface.
    window.setTimeout(() => this.fadeOut(this.onFaded ?? undefined), MORPH_SECONDS * 1000)
  }

  fadeOut(done?: () => void): void {
    if (!this.points.visible) {
      done?.()
      return
    }
    this.fading = true
    this.onFaded = done ?? null
  }

  /** Immediately hides the layer (cancel / error). */
  clear(): void {
    this.fading = false
    this.onFaded = null
    this.points.visible = false
    this.count = 0
    this.geometry.setDrawRange(0, 0)
  }

  /** Called from the render loop. */
  update(dt: number): void {
    if (!this.points.visible) return
    const u = this.material.uniforms
    u.uTime!.value += dt
    if (this.morphDriver === 'tween' && u.uMorph!.value < 1) u.uMorph!.value = Math.min(1, u.uMorph!.value + dt / MORPH_SECONDS)
    if (this.fading) {
      u.uOpacity!.value = Math.max(0, u.uOpacity!.value - dt / FADE_SECONDS)
      if (u.uOpacity!.value === 0) {
        const cb = this.onFaded
        this.clear()
        cb?.()
      }
    } else if (u.uOpacity!.value < 0.9) u.uOpacity!.value = Math.min(0.9, u.uOpacity!.value + dt * 2)
  }

  dispose(): void {
    this.points.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
  }

  // ── Internals ──────────────────────────────────────────────────────────
  private u(name: string, value: number): void {
    this.material.uniforms[name]!.value = value
  }

  /** Bakes the on-screen positions into `from` so a new target morphs from where points are now. */
  private captureCurrent(nextCount: number): void {
    const m = this.material.uniforms.uMorph!.value as number
    const old = this.count
    for (let i = 0; i < old; i++) {
      const t = smooth(Math.min(1, Math.max(0, (m - this.seeds[i]! * 0.25) / 0.75)))
      for (let a = 0; a < 3; a++) this.from[i * 3 + a] = this.from[i * 3 + a]! + (this.to[i * 3 + a]! - this.from[i * 3 + a]!) * t
    }
    // New points emerge from random existing ones (or the origin area).
    for (let i = old; i < nextCount; i++) {
      if (old > 0) {
        const j = Math.floor(Math.random() * old) * 3
        this.from.copyWithin(i * 3, j, j + 3)
      } else this.from.set([0, 0, 0], i * 3)
    }
  }

  private beginTween(): void {
    this.morphDriver = 'tween'
    this.u('uMorph', 0)
    this.fading = false
    this.flush()
  }

  private flush(): void {
    for (const name of ['position', 'aFrom', 'color'] as const) {
      const a = this.geometry.getAttribute(name) as THREE.BufferAttribute
      a.clearUpdateRanges()
      a.addUpdateRange(0, this.count * 3)
      a.needsUpdate = true
    }
    this.geometry.setDrawRange(0, this.count)
  }
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

function randomDirection(): THREE.Vector3 {
  const u = Math.random() * 2 - 1
  const th = Math.random() * Math.PI * 2
  const s = Math.sqrt(1 - u * u)
  return new THREE.Vector3(s * Math.cos(th), u, s * Math.sin(th))
}
