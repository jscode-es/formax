import * as THREE from 'three'

const COLOR = 0x8b8fff
const ACTIVE_COLOR = 0xc4c6ff

/** Box outlines around selected objects. TODO(B2.2): replace with a real outline pass. */
export class SelectionHelpers {
  private helpers = new Map<string, THREE.BoxHelper>()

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
        helper = new THREE.BoxHelper(object, COLOR)
        helper.userData.formaxHelper = true
        ;(helper.material as THREE.LineBasicMaterial).depthTest = false
        helper.renderOrder = 999
        this.scene.add(helper)
        this.helpers.set(id, helper)
      }
      ;(helper.material as THREE.LineBasicMaterial).color.setHex(id === activeId ? ACTIVE_COLOR : COLOR)
    }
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
