import { gc, putTexture } from '../project/scene-ops'
import type { Canvas2DDoc, Scene, TextureAsset } from '../project/types'
import type { Command } from './command'

const withCanvases = (scene: Scene, canvases: Record<string, Canvas2DDoc>): Scene => ({ ...scene, canvases })

/** Adds a canvas whose layer textures are given (already encoded). */
export function createCanvas(canvas: Canvas2DDoc, textures: TextureAsset[]): Command {
  return {
    labelKey: 'history.newCanvas',
    labelParams: { name: canvas.name },
    apply: (scene) => {
      let s = scene
      for (const t of textures) s = putTexture(s, t)
      return withCanvases(s, { ...(s.canvases ?? {}), [canvas.id]: canvas })
    },
  }
}

/** Replaces a canvas (layers, order, settings) after editing; old layer textures are collected. */
export function updateCanvas(canvas: Canvas2DDoc, textures: TextureAsset[], labelKey = 'history.editCanvas'): Command {
  return {
    labelKey,
    labelParams: { name: canvas.name },
    apply: (scene) => {
      if (!scene.canvases?.[canvas.id]) return scene
      let s = scene
      for (const t of textures) s = putTexture(s, t)
      return gc(withCanvases(s, { ...s.canvases, [canvas.id]: canvas }))
    },
  }
}

export function renameCanvas(id: string, name: string): Command {
  return {
    labelKey: 'history.renameCanvas',
    labelParams: { name },
    apply: (scene) => {
      const c = scene.canvases?.[id]
      return c ? withCanvases(scene, { ...scene.canvases, [id]: { ...c, name } }) : scene
    },
  }
}

export function deleteCanvas(id: string): Command {
  return {
    labelKey: 'history.deleteCanvas',
    labelParams: { name: '' },
    apply: (scene) => {
      if (!scene.canvases?.[id]) return scene
      const canvases = { ...scene.canvases }
      delete canvases[id]
      return gc(withCanvases(scene, canvases))
    },
  }
}
