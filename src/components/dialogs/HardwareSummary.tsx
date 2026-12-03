'use client'

import { Cpu, HardDrive, MemoryStick, Monitor, MonitorCog } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon } from '@kivora/nextjs'
import { useFormaxApi } from '@/hooks/use-formax-api'
import type { HardwareProfile } from '@shared/types/system'

const OS_NAMES: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }
const gb = (mb: number) => `${Math.round((mb / 1024) * 10) / 10} GB`

/** "Your computer": what the app detected, so compatibility verdicts are understandable. */
export function HardwareSummary({ refreshKey }: { refreshKey?: unknown }) {
  const { t } = useTranslation()
  const api = useFormaxApi()
  const [hw, setHw] = useState<HardwareProfile | null>(null)

  useEffect(() => {
    let alive = true
    api?.app
      .getHardware()
      .then((h) => alive && setHw(h))
      .catch(() => alive && setHw(null))
    return () => {
      alive = false
    }
  }, [api, refreshKey])

  if (!hw) return null
  const gpus = hw.gpus.length
    ? hw.gpus.map((g) => `${g.name}${g.vramMb ? ` · ${gb(g.vramMb)}` : ''}`).join(' + ')
    : t('aiModels.hw.noGpu')
  return (
    <div className="hw-summary" aria-label={t('aiModels.hw.title')}>
      <span className="hw-title">{t('aiModels.hw.title')}</span>
      <span title={hw.os.release}>
        <Icon icon={Monitor} size={12} /> {OS_NAMES[hw.os.platform] ?? hw.os.platform} · {hw.os.arch}
      </span>
      <span title={hw.cpu.model}>
        <Icon icon={Cpu} size={12} /> {t('aiModels.hw.cores', { count: hw.cpu.cores })}
      </span>
      <span>
        <Icon icon={MemoryStick} size={12} /> {gb(hw.ramMb)} RAM
      </span>
      <span>
        <Icon icon={MonitorCog} size={12} /> {gpus}
      </span>
      {hw.freeDiskMb != null && (
        <span>
          <Icon icon={HardDrive} size={12} /> {t('aiModels.hw.freeDisk', { size: gb(hw.freeDiskMb) })}
        </span>
      )}
    </div>
  )
}
