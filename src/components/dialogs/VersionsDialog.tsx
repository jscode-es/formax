'use client'

import { History, RotateCcw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Empty, EmptyDescription, Icon, ScrollArea } from '@kivora/nextjs'
import { toast } from '@/lib/notify/toast'
import { useFormaxApi } from '@/hooks/use-formax-api'
import { listVersions, readVersion, type ProjectVersion } from '@/lib/project/versions'
import { useDialogStore } from '@/stores/dialog-store'
import { useDocumentStore } from '@/stores/document-store'

const fmtDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })
const fmtNum = new Intl.NumberFormat('es-ES')

/** File › Versions…: snapshots taken on every save, restorable as unsaved changes. */
export function VersionsDialog() {
  const { t } = useTranslation()
  const open = useDialogStore((s) => s.versionsOpen)
  const setOpen = useDialogStore((s) => s.setVersionsOpen)
  const projectId = useDocumentStore((s) => s.history.present.id)
  const [versions, setVersions] = useState<ProjectVersion[] | null>(null)
  const api = useFormaxApi()

  useEffect(() => {
    if (!open) return
    let cancelled = false
    void listVersions(projectId).then((v) => !cancelled && setVersions(v))
    return () => {
      cancelled = true
    }
  }, [open, projectId])

  const restore = async (v: ProjectVersion) => {
    try {
      const project = await readVersion(projectId, v.id)
      const doc = useDocumentStore.getState()
      // Restored content becomes the current, unsaved state (keeps the file path; undo history restarts).
      doc.load({ ...doc.saved, scene: project.scene }, doc.filePath)
      useDocumentStore.setState((s) => ({ history: { ...s.history, present: { ...s.history.present, updatedAt: new Date().toISOString() } } }))
      setOpen(false)
      toast.success(t('versions.restored', { date: fmtDate.format(new Date(v.savedAt)) }))
    } catch (err) {
      console.error(err)
      toast.error(t('versions.restoreError'))
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="versions-dialog">
        <DialogHeader>
          <DialogTitle>{t('versions.title')}</DialogTitle>
          <DialogDescription>{t('versions.description')}</DialogDescription>
        </DialogHeader>
        <ScrollArea className="versions-list">
          {versions && versions.length === 0 ? (
            <Empty size="sm">
              <EmptyDescription>{t(api ? 'versions.empty' : 'project.desktopOnly')}</EmptyDescription>
            </Empty>
          ) : (
            (versions ?? []).map((v, i) => (
              <div key={v.id} className="version-row">
                <Icon icon={History} size={14} />
                <div className="version-info">
                  <strong>{fmtDate.format(new Date(v.savedAt))}</strong>
                  <span>
                    {i === 0 ? `${t('versions.latest')} · ` : ''}
                    {t('versions.triangles', { count: v.triangles, formatted: fmtNum.format(v.triangles) })}
                  </span>
                </div>
                <Button size="sm" variant="outline" onClick={() => void restore(v)}>
                  <Icon icon={RotateCcw} size={12} />
                  {t('versions.restore')}
                </Button>
              </div>
            ))
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
