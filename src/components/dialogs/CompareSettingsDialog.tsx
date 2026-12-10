'use client'

import { FlaskConical } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon, ToggleGroup, ToggleGroupItem } from '@kivora/nextjs'
import { DEFAULT_BENCH_IDS, type BenchPainter } from '@/core/ai/bench'
import { benchConfigs, benchReference, configInstalled, configModelName, runComparison } from '@/lib/ai/bench'
import { useAiStore } from '@/stores/ai-store'
import { useDialogStore } from '@/stores/dialog-store'

const PAINTERS: BenchPainter[] = ['none', 'hunyuan3d-2paint', 'trellis2-texture']

/** AI › Compare settings (B19.0.3): pick the configurations and the painter, then run them in a row. */
export function CompareSettingsDialog() {
  const open = useDialogStore((s) => s.compareOpen)
  const setOpen = useDialogStore((s) => s.setCompareOpen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="help-dialog compare-dialog">
        {/* Mounted on each opening, so it reads the installed models and the image again. */}
        {open && <CompareForm onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function CompareForm({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const models = useAiStore((s) => s.models)
  const busy = useAiStore((s) => s.busy)
  const [picked, setPicked] = useState<string[]>([...DEFAULT_BENCH_IDS])
  const [painter, setPainter] = useState<BenchPainter>('none')
  const image = benchReference()

  useEffect(() => {
    const api = window.formax
    if (api) void api.ai.models.list().then((list) => useAiStore.setState({ models: list }))
  }, [])

  const configs = benchConfigs()
  const ready = configs.filter((c) => picked.includes(c.id) && configInstalled(c, models))
  const toggle = (id: string, on: boolean) => setPicked((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)))

  const start = () => {
    onClose()
    void runComparison(ready.map((c) => c.id), painter)
  }

  return (
    <div className="compare-form">
      <DialogHeader>
        <DialogTitle className="help-title">{t('aiBench.title')}</DialogTitle>
        <DialogDescription>{t('aiBench.description')}</DialogDescription>
      </DialogHeader>

      <div className="compare-image">
        {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
        {image ? <img src={image.previewUrl} alt="" /> : null}
        <span>{image ? t('aiBench.imageFrom', { name: image.name }) : t('aiBench.needImage')}</span>
      </div>

      <div className="compare-list" role="group" aria-label={t('aiBench.configsLabel')}>
        {configs.map((c) => {
          const installed = configInstalled(c, models)
          return (
            <label key={c.id} className={`compare-row${installed ? '' : ' is-disabled'}`}>
              <Checkbox checked={installed && picked.includes(c.id)} disabled={!installed} onCheckedChange={(v) => toggle(c.id, v === true)} />
              <span className="compare-name">{t(`aiBench.configs.${c.id}`)}</span>
              <span className="compare-meta">{installed ? configModelName(c) : t('aiBench.notInstalled', { name: configModelName(c) })}</span>
            </label>
          )
        })}
      </div>

      <div className="compare-painter">
        <span>{t('aiBench.painter')}</span>
        <ToggleGroup type="single" value={painter} onValueChange={(v) => v && setPainter(v as BenchPainter)}>
          {PAINTERS.map((p) => (
            <ToggleGroupItem key={p} value={p} size="sm">
              {t(`aiBench.painters.${p}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <p className="compare-note">{t('aiBench.note')}</p>

      <DialogFooter>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="button" size="sm" disabled={!image || !ready.length || !!busy} onClick={start}>
          <Icon icon={FlaskConical} size={14} />
          {t('aiBench.start', { count: ready.length })}
        </Button>
      </DialogFooter>
    </div>
  )
}
