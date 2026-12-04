'use client'

import { FilePlus2, ImagePlus } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Icon } from '@kivora/nextjs'
import { Canvas2DView } from '@/engine/canvas2d/canvas2d-view'
import { executeCommand } from '@/lib/commands/app-commands'
import { useCanvas2DStore } from '@/stores/canvas2d-store'

/** Design 2D editor, over the 3D viewport while the workspace is open (B15.1). */
export function Canvas2DEditor() {
  const { t } = useTranslation()
  const ref = useRef<HTMLDivElement>(null)
  const hasCanvas = useCanvas2DStore((s) => s.binding !== null)
  const loading = useCanvas2DStore((s) => s.loading)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const view = new Canvas2DView(el)
    view.set(useCanvas2DStore.getState().binding)
    const unsub = useCanvas2DStore.subscribe((s, prev) => {
      if (s.binding !== prev.binding) view.set(s.binding)
      else if (s.revision !== prev.revision) view.refresh(s.changed)
    })
    return () => {
      unsub()
      view.dispose()
    }
  }, [])

  return (
    <div className="canvas2d-editor">
      <div ref={ref} className="canvas2d-host" />
      {!hasCanvas && (
        <div className="canvas2d-empty">
          <p>{t(loading ? 'design2d.loading' : 'design2d.empty')}</p>
          {!loading && (
            <div className="canvas2d-empty-actions">
              <Button size="sm" onClick={() => executeCommand('design-2d.newCanvas')}>
                <Icon icon={FilePlus2} size={13} /> {t('tools.newCanvas')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => executeCommand('design-2d.importImage')}>
                <Icon icon={ImagePlus} size={13} /> {t('tools.importImage')}
              </Button>
            </div>
          )}
        </div>
      )}
      <p className="viewport-hint canvas2d-hint">{t('design2d.hint')}</p>
    </div>
  )
}
