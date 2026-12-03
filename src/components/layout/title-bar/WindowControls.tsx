'use client'

import { Copy, Minus, Square, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@kivora/nextjs'
import type { FormaxApi } from '@shared/types/formax-api'

export function WindowControls({ api }: { api: FormaxApi }) {
  const { t } = useTranslation()
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    void api.window.isMaximized().then(setMaximized)
    return api.window.onMaximizedChange(setMaximized)
  }, [api])

  return (
    <div className="window-controls" onDoubleClick={(e) => e.stopPropagation()}>
      <button type="button" title={t('window.minimize')} aria-label={t('window.minimize')} onClick={() => api.window.minimize()}>
        <Icon icon={Minus} size={14} />
      </button>
      <button
        type="button"
        title={t(maximized ? 'window.restore' : 'window.maximize')}
        aria-label={t(maximized ? 'window.restore' : 'window.maximize')}
        onClick={() => api.window.toggleMaximize()}
      >
        <Icon icon={maximized ? Copy : Square} size={12} className={maximized ? 'flip-x' : undefined} />
      </button>
      <button type="button" className="close" title={t('window.close')} aria-label={t('window.close')} onClick={() => api.window.close()}>
        <Icon icon={X} size={15} />
      </button>
    </div>
  )
}
