import * as THREE from 'three'

/** Layers the selected meshes are put on for the mask render (layer 0 stays the normal scene). */
const LAYER_SELECTED = 1
const LAYER_ACTIVE = 2

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

/**
 * Edge detection on the mask: red = selected, green = active. A pixel outside a shape
 * with that shape within `thickness` pixels becomes outline (drawn over occluders too,
 * so a hidden selection stays visible).
 */
const fragmentShader = /* glsl */ `
  uniform sampler2D mask;
  uniform vec2 texel;
  uniform float thickness;
  uniform vec3 selectedColor;
  uniform vec3 activeColor;
  varying vec2 vUv;
  void main() {
    vec4 here = texture2D(mask, vUv);
    float s = 0.0;
    float a = 0.0;
    for (int ring = 1; ring <= 2; ring++) {
      float r = thickness * float(ring) * 0.5;
      for (int i = 0; i < 8; i++) {
        float ang = float(i) * 0.78539816;
        vec4 m = texture2D(mask, vUv + vec2(cos(ang), sin(ang)) * r * texel);
        s = max(s, m.r);
        a = max(a, m.g);
      }
    }
    float edgeA = a * (1.0 - here.g);
    float edgeS = s * (1.0 - here.r) * (1.0 - here.g);
    if (edgeA > 0.5) gl_FragColor = vec4(activeColor, 1.0);
    else if (edgeS > 0.5) gl_FragColor = vec4(selectedColor, 1.0);
    else discard;
  }
`

/**
 * Real selection outline (B16.5) without a post-processing framework: the selected
 * meshes are rendered flat into a small mask target (only they are drawn, via layers),
 * then one full-screen pass draws their silhouette edges over the frame.
 * Cost when something is selected: one extra flat draw of the selected meshes plus one
 * full-screen pass; nothing when the selection is empty.
 */
export class SelectionOutline {
  private readonly mask: THREE.WebGLRenderTarget
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly quadScene = new THREE.Scene()
  private readonly selectedMat = new THREE.MeshBasicMaterial({ color: 0xff0000, side: THREE.DoubleSide })
  private readonly activeMat = new THREE.MeshBasicMaterial({ color: 0x00ff00, side: THREE.DoubleSide })
  private marked: THREE.Object3D[] = []
  private readonly clearColor = new THREE.Color()

  constructor(selected = 0x8b8fff, active = 0xc4c6ff) {
    this.mask = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, type: THREE.UnsignedByteType })
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: {
          mask: { value: this.mask.texture },
          texel: { value: new THREE.Vector2(1, 1) },
          thickness: { value: 2 },
          selectedColor: { value: new THREE.Color(selected) },
          activeColor: { value: new THREE.Color(active) },
        },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    )
    this.quad.frustumCulled = false
    this.quadScene.add(this.quad)
  }

  /** Meshes under each selected object go on the outline layers; returns the objects that have none. */
  setSelection(objects: Map<string, THREE.Object3D>, activeId: string | null): Map<string, THREE.Object3D> {
    for (const o of this.marked) {
      o.layers.disable(LAYER_SELECTED)
      o.layers.disable(LAYER_ACTIVE)
    }
    this.marked = []
    const withoutMesh = new Map<string, THREE.Object3D>()
    for (const [id, root] of objects) {
      let found = false
      root.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh || o.userData.formaxHelper) return
        o.layers.enable(id === activeId ? LAYER_ACTIVE : LAYER_SELECTED)
        this.marked.push(o)
        found = true
      })
      if (!found) withoutMesh.set(id, root)
    }
    return withoutMesh
  }

  get empty(): boolean {
    return this.marked.length === 0
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    const w = Math.max(1, Math.round(width * pixelRatio))
    const h = Math.max(1, Math.round(height * pixelRatio))
    this.mask.setSize(w, h)
    this.quad.material.uniforms.texel!.value.set(1 / w, 1 / h)
    this.quad.material.uniforms.thickness!.value = Math.max(1.5, 1.5 * pixelRatio)
  }

  setColors(selected: number, active: number): void {
    this.quad.material.uniforms.selectedColor!.value.setHex(selected)
    this.quad.material.uniforms.activeColor!.value.setHex(active)
  }

  /** Call right after the main render (draws over the current frame). */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.empty) return
    const prevMask = camera.layers.mask
    const prevOverride = scene.overrideMaterial
    const prevBackground = scene.background
    const prevAutoClear = renderer.autoClear
    const prevAlpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clearColor)
    scene.background = null
    renderer.autoClear = false
    renderer.setClearColor(0x000000, 0)

    // 1. Coverage mask: selected (red), active on top (green).
    renderer.setRenderTarget(this.mask)
    renderer.clear()
    scene.overrideMaterial = this.selectedMat
    camera.layers.set(LAYER_SELECTED)
    renderer.render(scene, camera)
    scene.overrideMaterial = this.activeMat
    camera.layers.set(LAYER_ACTIVE)
    renderer.render(scene, camera)

    camera.layers.mask = prevMask
    scene.overrideMaterial = prevOverride
    scene.background = prevBackground
    renderer.setRenderTarget(null)
    renderer.setClearColor(this.clearColor, prevAlpha)

    // 2. Edges over the frame.
    renderer.render(this.quadScene, this.quadCamera)
    renderer.autoClear = prevAutoClear
  }

  dispose(): void {
    this.mask.dispose()
    this.quad.geometry.dispose()
    this.quad.material.dispose()
    this.selectedMat.dispose()
    this.activeMat.dispose()
  }
}
