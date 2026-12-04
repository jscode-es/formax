'use client'

import { Image as ImageIcon, Pencil, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon } from '@kivora/nextjs'
import { deleteCanvasConfirm, openCanvas, renameCanvasPrompt } from '@/lib/canvas2d/canvas-mode'
import { useCanvas2DStore } from '@/stores/canvas2d-store'
import { useDocumentStore } from '@/stores/document-store'

/** Canvases of the project (Design 2D side bar). */
export function CanvasList() {
  const { t } = useTranslation()
  const canvases = useDocumentStore((s) => s.history.present.scene.canvases)
  const activeId = useCanvas2DStore((s) => s.activeId)
  const list = Object.values(canvases ?? {})
  return (
    <div className="canvas-list">
      <span className="option-label">{t('design2d.canvases')}</span>
      {list.length === 0 ? (
        <p className="option-note">{t('design2d.noCanvases')}</p>
      ) : (
        <ul>
          {list.map((c) => (
            <li key={c.id} className={c.id === activeId ? 'canvas-item active' : 'canvas-item'}>
              <button type="button" className="canvas-item-name" onClick={() => openCanvas(c.id)} onDoubleClick={() => void renameCanvasPrompt(c.id)}>
                <Icon icon={ImageIcon} size={13} />
                <span>{c.name}</span>
                <small>
                  {c.width} × {c.height}
                </small>
              </button>
              <Button variant="ghost" size="sm" className="icon-button" aria-label={t('design2d.rename')} onClick={() => void renameCanvasPrompt(c.id)}>
                <Icon icon={Pencil} size={12} />
              </Button>
              <Button variant="ghost" size="sm" className="icon-button" aria-label={t('design2d.delete')} onClick={() => void deleteCanvasConfirm(c.id)}>
                <Icon icon={Trash2} size={12} />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
