'use client'

import { useTranslation } from 'react-i18next'
import { NumberInput } from '@/components/ui/NumberInput'
import { transformCommand } from '@/lib/animation/animation-mode'
import type { Vec3 } from '@/core/project/types'
import { computeBounds } from '@/geometry/mesh/mesh-data'
import { useAnimationStore } from '@/stores/animation-store'
import { useDocumentStore } from '@/stores/document-store'
import type { TransformBinding } from '@/workspaces/options-types'

const RAD = Math.PI / 180
const round = (n: number) => Number(n.toFixed(4))

/** Base (unscaled) size of a mesh node, from its geometry bounds. */
function baseSize(meshPositions: Float32Array | undefined): Vec3 {
  if (!meshPositions) return [0, 0, 0]
  const { min, max } = computeBounds({ positions: meshPositions, indices: new Uint32Array() })
  return [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
}

/** X/Y/Z fields bound to the active object's transform (position, rotation in degrees, scale, dimensions). */
export function TransformField({ bind, label, unit, step }: { bind: TransformBinding; label: string; unit?: string; step?: number }) {
  const { t } = useTranslation()
  const node = useDocumentStore((s) => (s.selection.activeId ? s.history.present.scene.nodes[s.selection.activeId] : undefined))
  const positions = useDocumentStore((s) => (node?.kind === 'mesh' ? s.history.present.scene.meshes[node.meshId]?.positions : undefined))
  // An animated object shows its values at the current frame.
  const posed = useAnimationStore((s) => (node ? s.pose.get(node.id) : undefined))

  if (!node) {
    return (
      <div className="option-stack">
        <span className="option-label">{label}</span>
        <p className="option-note">{t('options.selectObject')}</p>
      </div>
    )
  }

  const tr = { ...node.transform, ...posed }
  const size = bind === 'dimensions' ? baseSize(positions) : null
  const value: Vec3 =
    bind === 'position'
      ? tr.position
      : bind === 'rotation'
        ? [tr.rotation[0] / RAD, tr.rotation[1] / RAD, tr.rotation[2] / RAD]
        : bind === 'scale'
          ? tr.scale
          : [size![0] * tr.scale[0], size![1] * tr.scale[1], size![2] * tr.scale[2]]

  const commit = (axis: number, n: number) => {
    const next = [...value] as Vec3
    next[axis] = n
    let patch
    if (bind === 'position') patch = { position: next }
    else if (bind === 'rotation') patch = { rotation: [next[0] * RAD, next[1] * RAD, next[2] * RAD] as Vec3 }
    else if (bind === 'scale') patch = { scale: next }
    else {
      // Dimensions → scale; axes with no extent (flat plane) keep their scale.
      patch = { scale: next.map((d, i) => (size![i]! > 1e-9 ? d / size![i]! : tr.scale[i]!)) as Vec3 }
    }
    useDocumentStore.getState().execute(transformCommand([{ id: node.id, transform: patch }], `panel:${node.id}:${bind}`))
  }

  return (
    <div className="option-stack">
      <span className="option-label">
        {label}
        {unit && <span className="option-unit">({unit})</span>}
      </span>
      <div className="option-vector">
        {(['X', 'Y', 'Z'] as const).map((axis, i) => (
          <NumberInput
            key={axis}
            prefix={axis}
            className={`axis-${axis.toLowerCase()}`}
            value={round(value[i]!)}
            step={step}
            min={bind === 'dimensions' ? 0 : undefined}
            ariaLabel={`${label} ${axis}`}
            onCommit={(n) => commit(i, n)}
          />
        ))}
      </div>
    </div>
  )
}
