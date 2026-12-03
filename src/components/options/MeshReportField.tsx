'use client'

import { CircleCheck, TriangleAlert, Wrench } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Icon } from '@kivora/nextjs'
import { executeCommand } from '@/lib/commands/app-commands'
import { useDocumentStore } from '@/stores/document-store'
import { useMeshReportStore } from '@/stores/mesh-report-store'

const fmt = (n: number) => n.toLocaleString()

/** Print 3D › Checks: last analysis of the active mesh (B10.5). */
export function MeshReportField() {
  const { t } = useTranslation()
  const active = useDocumentStore((s) => {
    const id = s.selection.activeId
    const n = id ? s.history.present.scene.nodes[id] : undefined
    return n?.kind === 'mesh' ? { id: n.id, mesh: s.history.present.scene.meshes[n.meshId] } : null
  })
  const entry = useMeshReportStore((s) => (active ? s.reports[active.id] : undefined))

  if (!active) return <p className="option-note">{t('meshReport.selectMesh')}</p>
  if (!entry) return <p className="option-note">{t('meshReport.notAnalyzed')}</p>

  const r = entry.report
  const stale = entry.mesh !== active.mesh
  const issues: [string, number][] = (
    [
      ['holes', r.holes],
      ['openEdges', r.openEdges],
      ['nonManifoldEdges', r.nonManifoldEdges],
      ['flippedEdges', r.flippedEdges],
      ['degenerateTriangles', r.degenerateTriangles],
      ['smallComponents', r.smallComponents],
    ] as [string, number][]
  ).filter(([, n]) => n > 0)

  return (
    <div className="mesh-report">
      {stale && <p className="option-note">{t('meshReport.stale')}</p>}
      <p className={r.watertight ? 'mesh-report-status ok' : 'mesh-report-status warn'}>
        <Icon icon={r.watertight ? CircleCheck : TriangleAlert} size={13} />
        {t(r.watertight ? 'meshReport.watertight' : 'meshReport.notWatertight')}
      </p>
      <dl className="mesh-report-grid">
        <dt>{t('meshReport.triangles')}</dt>
        <dd>{fmt(r.triangles)}</dd>
        <dt>{t('meshReport.pieces')}</dt>
        <dd>{fmt(r.components)}</dd>
        <dt>{t('meshReport.size')}</dt>
        <dd>{r.size.map((v) => v.toFixed(3)).join(' × ')}</dd>
        {r.watertight && (
          <>
            <dt>{t('meshReport.volume')}</dt>
            <dd>{Math.abs(r.volume).toPrecision(4)}</dd>
          </>
        )}
      </dl>
      {issues.length > 0 && (
        <ul className="compat-issues">
          {issues.map(([k, n]) => (
            <li key={k}>
              <Icon icon={TriangleAlert} size={11} />
              {t(`meshReport.issues.${k}`, { count: n })}
            </li>
          ))}
        </ul>
      )}
      {(issues.length > 0 || r.volume < 0) && (
        <Button size="sm" variant="outline" onClick={() => executeCommand('print-3d.autoRepair')}>
          <Icon icon={Wrench} size={13} /> {t('tools.autoRepair')}
        </Button>
      )}
    </div>
  )
}
