'use client'

import { CircleCheck, TriangleAlert, Wrench } from 'lucide-react'
import { primaryMesh } from '@/core/project/scene-ops'
import { useTranslation } from 'react-i18next'
import { Button, Icon, Switch } from '@kivora/nextjs'
import { PROBLEM_COLORS } from '@/engine/viewport/problems-overlay'
import { executeCommand } from '@/lib/commands/app-commands'
import { useDocumentStore } from '@/stores/document-store'
import { useMeshReportStore } from '@/stores/mesh-report-store'

const fmt = (n: number) => n.toLocaleString()

/** Print 3D › Checks: last analysis of the active mesh (B10.5). */
export function MeshReportField() {
  const { t } = useTranslation()
  // Two primitive selections: a selector that builds an object would return a new value on every
  // call, and React's useSyncExternalStore would re-render forever.
  const activeId = useDocumentStore((s) => {
    const id = primaryMesh(s.history.present.scene, s.selection.activeId)
    return id && s.history.present.scene.nodes[id]?.kind === 'mesh' ? id : null
  })
  const activeMesh = useDocumentStore((s) => {
    const n = activeId ? s.history.present.scene.nodes[activeId] : undefined
    return n?.kind === 'mesh' ? s.history.present.scene.meshes[n.meshId] : undefined
  })
  const active = activeId ? { id: activeId, mesh: activeMesh } : null
  const entry = useMeshReportStore((s) => (active ? s.reports[active.id] : undefined))
  const showProblems = useMeshReportStore((s) => s.showProblems)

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
      {entry.print && (
        <>
          <p className="mesh-report-subtitle">{t('meshReport.printTitle')}</p>
          <dl className="mesh-report-grid">
            <dt>{t('meshReport.overhangs')}</dt>
            <dd className={entry.print.overhangRatio > 0.01 ? 'warn' : undefined}>{(entry.print.overhangRatio * 100).toFixed(1)} %</dd>
            <dt>{t('meshReport.thinWalls')}</dt>
            <dd className={entry.print.thinSamples > 0 ? 'warn' : undefined}>{(entry.print.thinRatio * 100).toFixed(1)} %</dd>
            <dt>{t('meshReport.thinnest')}</dt>
            <dd>{entry.print.thinnest === null ? '—' : `${(entry.print.thinnest * 1000).toFixed(2)} mm`}</dd>
          </dl>
          {entry.print.overhangRatio > 0.01 && <p className="option-note">{t('meshReport.overhangHint')}</p>}
          {entry.print.thinSamples > 0 && <p className="option-note">{t('meshReport.thinHint')}</p>}
        </>
      )}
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
      {!stale && issues.some(([k]) => k !== 'smallComponents') && (
        <div className="mesh-report-problems">
          <label className="mesh-report-toggle">
            <Switch checked={showProblems} onCheckedChange={(v: boolean) => useMeshReportStore.getState().setShowProblems(v)} />
            {t('meshReport.showProblems')}
          </label>
          {showProblems && (
            <ul className="mesh-report-legend">
              {r.openEdges > 0 && <li><i style={{ background: PROBLEM_COLORS.open }} />{t('meshReport.legend.open')}</li>}
              {r.nonManifoldEdges > 0 && <li><i style={{ background: PROBLEM_COLORS.nonManifold }} />{t('meshReport.legend.nonManifold')}</li>}
              {r.flippedEdges > 0 && <li><i style={{ background: PROBLEM_COLORS.flipped }} />{t('meshReport.legend.flipped')}</li>}
              {r.degenerateTriangles > 0 && <li><i style={{ background: PROBLEM_COLORS.degenerate }} />{t('meshReport.legend.degenerate')}</li>}
            </ul>
          )}
        </div>
      )}
      {(issues.length > 0 || r.volume < 0) && (
        <Button size="sm" variant="outline" onClick={() => executeCommand('print-3d.autoRepair')}>
          <Icon icon={Wrench} size={13} /> {t('tools.autoRepair')}
        </Button>
      )}
    </div>
  )
}
