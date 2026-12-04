'use client'

import { FlipHorizontal2, FlipVertical2, Image as ImageIcon, LayoutGrid, Maximize, RotateCw, WandSparkles, ZoomIn, ZoomOut } from 'lucide-react'
import { primaryMesh } from '@/core/project/scene-ops'
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { PanelHeader } from '@/components/layout/workbench/PanelHeader'
import { IconButton } from '@/components/ui/IconButton'
import { UvCanvas } from '@/engine/uv/uv-canvas'
import { uvCoverage } from '@/geometry/uv/island-ops'
import { executeCommand } from '@/lib/commands/app-commands'
import { applyIslandOp as apply, islandsOf, pickIsland } from '@/lib/uv/uv-editor'
import { useDocumentStore } from '@/stores/document-store'
import { useUvStore } from '@/stores/uv-store'

/** UV editor (B7.2): the active mesh's UV layout; select, move, rotate, flip and scale islands. */
export function UvEditor() {
  const { t } = useTranslation()
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<UvCanvas | null>(null)
  const active = useDocumentStore((s) => {
    const id = primaryMesh(s.history.present.scene, s.selection.activeId)
    const n = id ? s.history.present.scene.nodes[id] : undefined
    return n?.kind === 'mesh' ? n : null
  })
  const mesh = useDocumentStore((s) => (active ? s.history.present.scene.meshes[active.meshId] : undefined))
  const islands = useMemo(() => islandsOf(mesh), [mesh])
  const coverage = useMemo(() => (mesh?.uvs ? uvCoverage(mesh) : 0), [mesh])
  // The stored selection only applies to the object it was made on, and to islands that exist.
  const stored = useUvStore((s) => s)
  const selected = useMemo(
    () => (stored.nodeId === active?.id ? stored.selected.filter((i) => i < islands.length) : []),
    [stored, active?.id, islands.length],
  )

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const canvas = new UvCanvas(container, {
      onPick: (island, additive) => pickIsland(island, additive),
      onMove: (du, dv) => apply({ kind: 'translate', du, dv }),
    })
    canvasRef.current = canvas
    return () => {
      canvas.dispose()
      canvasRef.current = null
    }
  }, [])

  useEffect(() => {
    canvasRef.current?.setMesh(mesh ?? null, islands)
  }, [mesh, islands])

  useEffect(() => {
    canvasRef.current?.setSelection(selected)
  }, [selected])

  // The material's colour map under the layout.
  const showTexture = useUvStore((s) => s.showTexture)
  const albedo = useDocumentStore((s) => {
    const m = active ? s.history.present.scene.materials[active.materialId] : undefined
    return m?.maps.albedo ? s.history.present.scene.textures[m.maps.albedo] : undefined
  })
  useEffect(() => {
    if (!showTexture || !albedo) {
      canvasRef.current?.setBackground(null)
      return
    }
    let cancelled = false
    let bitmap: ImageBitmap | null = null
    createImageBitmap(new Blob([albedo.data.slice()], { type: albedo.mime })).then(
      (b) => {
        if (cancelled) return void b.close()
        bitmap = b
        canvasRef.current?.setBackground(b)
      },
      () => canvasRef.current?.setBackground(null),
    )
    return () => {
      cancelled = true
      bitmap?.close()
    }
  }, [albedo, showTexture])

  const none = !selected.length
  return (
    <section className="uv-editor" aria-label={t('uvEditor.title')}>
      <PanelHeader
        title={t('uvEditor.title')}
        actions={
          <>
            <IconButton icon={RotateCw} label={t('uvEditor.rotate')} disabled={none} onClick={() => apply({ kind: 'rotate', angle: -Math.PI / 2 })} />
            <IconButton icon={FlipHorizontal2} label={t('uvEditor.flipU')} disabled={none} onClick={() => apply({ kind: 'flip', axis: 'u' })} />
            <IconButton icon={FlipVertical2} label={t('uvEditor.flipV')} disabled={none} onClick={() => apply({ kind: 'flip', axis: 'v' })} />
            <IconButton icon={ZoomIn} label={t('uvEditor.grow')} disabled={none} onClick={() => apply({ kind: 'scale', factor: 1.1 })} />
            <IconButton icon={ZoomOut} label={t('uvEditor.shrink')} disabled={none} onClick={() => apply({ kind: 'scale', factor: 1 / 1.1 })} />
            <IconButton icon={LayoutGrid} label={t('tools.packIslands')} onClick={() => executeCommand('uv-textures.packIslands')} />
            <IconButton icon={ImageIcon} label={t('uvEditor.showTexture')} active={showTexture} onClick={() => useUvStore.setState({ showTexture: !showTexture })} />
            <IconButton icon={Maximize} label={t('uvEditor.fit')} onClick={() => canvasRef.current?.fit()} />
          </>
        }
      />
      <div ref={containerRef} className="uv-editor-canvas">
        {!active && <p className="uv-editor-empty">{t('uvEditor.selectMesh')}</p>}
        {active && mesh && !mesh.uvs && (
          <div className="uv-editor-empty">
            <p>{t('uvEditor.noUv')}</p>
            <button type="button" className="uv-editor-link" onClick={() => executeCommand('uv-textures.smartUnwrap')}>
              <WandSparkles size={12} /> {t('tools.smartUnwrap')}
            </button>
          </div>
        )}
      </div>
      <p className="uv-editor-status">
        {mesh?.uvs
          ? t('uvEditor.status', { islands: islands.length, selected: selected.length, coverage: Math.round(coverage * 100) })
          : '\u00a0'}
        <span>{t('uvEditor.hint')}</span>
      </p>
    </section>
  )
}
