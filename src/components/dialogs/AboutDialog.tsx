'use client'

import { BookOpen, Check, Copy, ExternalLink, Scale } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, Icon } from '@kivora/nextjs'
import { toast } from '@/lib/notify/toast'
import { useDialogStore } from '@/stores/dialog-store'
import type { AppInfo } from '@shared/types/formax-api'
import type { HardwareProfile } from '@shared/types/system'

/** Public source repository (same one the update check reads releases from). */
const REPOSITORY = 'https://github.com/jscode-es/formax'
const OS_NAMES: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' }
const gb = (mb: number) => `${Math.round((mb / 1024) * 10) / 10} GB`
/** Without Windows' software adapter, unless it is the only one. */
const realGpus = (gpus: HardwareProfile['gpus']) => {
  const real = gpus.filter((g) => !/basic render driver/i.test(g.name))
  return real.length ? real : gpus
}

/** Plain-text summary for bug reports: version, runtime and hardware. */
export function systemReport(info: AppInfo | null, hw: HardwareProfile | null): string {
  const lines = [`ForMax ${info?.version ?? '?'}`]
  if (info) lines.push(`Electron ${info.versions.electron} · Chromium ${info.versions.chrome} · Node ${info.versions.node}`)
  if (hw) {
    lines.push(`${OS_NAMES[hw.os.platform] ?? hw.os.platform} ${hw.os.release} (${hw.os.arch})`)
    lines.push(`CPU: ${hw.cpu.model} · ${hw.cpu.cores} threads · RAM ${gb(hw.ramMb)}`)
    for (const g of hw.gpus) lines.push(`GPU: ${g.name}${g.vramMb ? ` · ${gb(g.vramMb)}` : ''}${g.driver ? ` · driver ${g.driver}` : ''}`)
  } else if (info) {
    lines.push(`${OS_NAMES[info.platform] ?? info.platform}`)
  }
  return lines.join('\n')
}

/** Help › About ForMax. */
export function AboutDialog() {
  const open = useDialogStore((s) => s.help === 'about')
  const openHelp = useDialogStore((s) => s.openHelp)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && openHelp(null)}>
      <DialogContent className="help-dialog about-dialog">
        {/* Mounted on each opening, so its state starts fresh. */}
        <AboutContent />
      </DialogContent>
    </Dialog>
  )
}

function AboutContent() {
  const { t } = useTranslation()
  const openHelp = useDialogStore((s) => s.openHelp)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [hw, setHw] = useState<HardwareProfile | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const api = window.formax?.app
    void api?.getInfo().then(setInfo).catch(() => setInfo(null))
    void api?.getHardware().then(setHw).catch(() => setHw(null))
  }, [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(systemReport(info, hw))
      setCopied(true)
    } catch {
      toast.error(t('about.copyFailed'))
    }
  }

  return (
    <>
      <div className="about-hero">
        {/* eslint-disable-next-line @next/next/no-img-element -- static export, no image optimisation */}
        <img src="/images/formax-icon.png" alt="" width={88} height={88} />
        <DialogTitle className="about-name">ForMax</DialogTitle>
        <span className="about-version">{t('about.version', { version: info?.version ?? '—' })}</span>
        <DialogDescription className="about-tagline">{t('about.tagline')}</DialogDescription>
      </div>

      <dl className="about-facts">
        <dt>{t('about.runtime')}</dt>
        <dd className="mono">{info ? `Electron ${info.versions.electron} · Chromium ${info.versions.chrome} · Node ${info.versions.node}` : '—'}</dd>
        <dt>{t('about.system')}</dt>
        <dd>{hw ? `${OS_NAMES[hw.os.platform] ?? hw.os.platform} ${hw.os.release} · ${hw.os.arch}` : info ? (OS_NAMES[info.platform] ?? info.platform) : '—'}</dd>
        {hw && hw.gpus.length > 0 && (
          <>
            <dt>{t('about.gpu')}</dt>
            <dd>{realGpus(hw.gpus).map((g) => `${g.name}${g.vramMb ? ` · ${gb(g.vramMb)}` : ''}`).join(' + ')}</dd>
          </>
        )}
      </dl>

      <DialogFooter className="about-actions">
        <div className="about-links">
          <Button variant="ghost" size="sm" onClick={() => openHelp('docs')}>
            <Icon icon={BookOpen} size={14} />
            {t('menu.docs')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => openHelp('legal')}>
            <Icon icon={Scale} size={14} />
            {t('menu.legal')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void window.open(REPOSITORY, '_blank')}>
            <Icon icon={ExternalLink} size={14} />
            GitHub
          </Button>
        </div>
        <Button size="sm" onClick={() => void copy()}>
          <Icon icon={copied ? Check : Copy} size={14} />
          {copied ? t('about.copied') : t('about.copy')}
        </Button>
      </DialogFooter>
    </>
  )
}
