import * as THREE from 'three'

/** Box outlines for selected objects without a mesh (lights, cameras, point clouds); meshes use SelectionOutline. */
export class SelectionHelpers {
  private helpers = new Map<string, THREE.BoxHelper>()
  private color = 0x8b8fff
  private activeColor = 0xc4c6ff
  private activeId: string | null = null

  setColors(color: number, active: number): void {
    this.color = color
    this.activeColor = active
    for (const [id, h] of this.helpers) (h.material as THREE.LineBasicMaterial).color.setHex(id === this.activeId ? active : color)
  }

  constructor(private readonly scene: THREE.Scene) {}

  update(objects: Map<string, THREE.Object3D>, activeId: string | null): void {
    for (const [id, helper] of this.helpers) {
      if (!objects.has(id)) {
        helper.removeFromParent()
        helper.dispose()
        this.helpers.delete(id)
      }
    }
    for (const [id, object] of objects) {
      let helper = this.helpers.get(id)
      if (!helper) {
        helper = new THREE.BoxHelper(object, this.color)
        helper.userData.formaxHelper = true
        ;(helper.material as THREE.LineBasicMaterial).depthTest = false
        helper.renderOrder = 999
        this.scene.add(helper)
        this.helpers.set(id, helper)
      }
      ;(helper.material as THREE.LineBasicMaterial).color.setHex(id === activeId ? this.activeColor : this.color)
    }
    this.activeId = activeId
  }

  /** Call every frame: follows moving objects. */
  refresh(): void {
    for (const h of this.helpers.values()) h.update()
  }

  dispose(): void {
    for (const h of this.helpers.values()) {
      h.removeFromParent()
      h.dispose()
    }
    this.helpers.clear()
  }
}
