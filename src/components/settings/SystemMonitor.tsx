'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { SystemStats } from '@shared/system/stats'

/** Seconds of history drawn in each chart (one sample per second). */
const HISTORY = 60

const gb = (mb: number) => `${(mb / 1024).toFixed(1)} GB`
const rate = (bps: number) => (bps >= 1e9 ? `${(bps / 1e9).toFixed(1)} GB/s` : bps >= 1e6 ? `${(bps / 1e6).toFixed(1)} MB/s` : `${Math.round(bps / 1e3)} KB/s`)

interface Series {
  id: string
  title: string
  /** Current value, large. */
  value: string
  detail: string
  /** One value per sample (null = not available at that moment). */
  points: (number | null)[]
  max: number
  format: (v: number) => string
}

/**
 * Settings › Performance: CPU, RAM, GPU, VRAM and disk over the last minute. Asks the main
 * process once a second while it is on screen (the samplers stop on their own when it closes).
 */
export function SystemMonitor() {
  const { t } = useTranslation()
  const [samples, setSamples] = useState<SystemStats[]>([])

  useEffect(() => {
    const api = window.formax?.app
    if (!api?.systemStats) return
    let alive = true
    const tick = () =>
      void api
        .systemStats()
        .then((s) => alive && setSamples((prev) => [...prev.slice(-(HISTORY - 1)), s]))
        .catch(() => {})
    tick()
    const timer = setInterval(tick, 1000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  if (!window.formax?.app?.systemStats) return <p className="settings-row-desc">{t('project.desktopOnly')}</p>
  const last = samples.at(-1)
  if (!last) return <p className="settings-row-desc">{t('monitor.starting')}</p>

  const series: Series[] = [
    {
      id: 'cpu',
      title: t('monitor.cpu'),
      value: `${Math.round(last.cpuPercent)} %`,
      detail: t('monitor.cpuDetail'),
      points: samples.map((s) => s.cpuPercent),
      max: 100,
      format: (v) => `${Math.round(v)} %`,
    },
    {
      id: 'ram',
      title: t('monitor.ram'),
      value: gb(last.ram.usedMb),
      detail: t('monitor.ramDetail', { total: gb(last.ram.totalMb), app: gb(last.ram.appMb) }),
      points: samples.map((s) => s.ram.usedMb),
      max: last.ram.totalMb,
      format: gb,
    },
  ]
  if (last.gpu || samples.some((s) => s.gpu)) {
    const g = last.gpu
    series.push(
      {
        id: 'gpu',
        title: t('monitor.gpu'),
        value: g ? `${Math.round(g.percent)} %` : '—',
        detail: g ? `${g.name}${g.tempC !== null ? ` · ${g.tempC} °C` : ''}` : t('monitor.unavailable'),
        points: samples.map((s) => s.gpu?.percent ?? null),
        max: 100,
        format: (v) => `${Math.round(v)} %`,
      },
      {
        id: 'vram',
        title: t('monitor.vram'),
        value: g ? gb(g.vramUsedMb) : '—',
        detail: g ? t('monitor.ofTotal', { total: gb(g.vramTotalMb) }) : t('monitor.unavailable'),
        points: samples.map((s) => s.gpu?.vramUsedMb ?? null),
        max: g?.vramTotalMb ?? Math.max(1, ...samples.map((s) => s.gpu?.vramTotalMb ?? 0)),
        format: gb,
      },
    )
  }
  const d = last.disk
  const diskPoints = samples.map((s) => (s.disk ? s.disk.readBps + s.disk.writeBps : null))
  series.push({
    id: 'disk',
    title: t('monitor.disk'),
    value: d ? rate(d.readBps + d.writeBps) : '—',
    detail: [d ? t('monitor.diskDetail', { read: rate(d.readBps), write: rate(d.writeBps) }) : t('monitor.diskUnavailable'), last.diskSpace ? t('monitor.diskFree', { free: gb(last.diskSpace.freeMb), total: gb(last.diskSpace.totalMb) }) : null]
      .filter(Boolean)
      .join(' · '),
    points: diskPoints,
    // Throughput has no natural ceiling: the chart scales to the busiest second shown.
    max: Math.max(10e6, ...diskPoints.map((v) => v ?? 0)) * 1.15,
    format: rate,
  })

  return (
    <div className="monitor">
      <div className="monitor-grid">
        {series.map((s) => (
          <MonitorCard key={s.id} series={s} />
        ))}
      </div>
      <p className="settings-row-desc">{t('monitor.note', { seconds: HISTORY })}</p>
    </div>
  )
}

const W = 240
const H = 64

function MonitorCard({ series: s }: { series: Series }) {
  const { t } = useTranslation()
  const [hover, setHover] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  // Right-aligned: the newest sample is always at the right edge, older ones scroll left.
  const offset = HISTORY - s.points.length
  const x = (i: number) => ((offset + i) / (HISTORY - 1)) * W
  const y = (v: number) => H - 2 - (Math.min(v, s.max) / (s.max || 1)) * (H - 6)
  const segments: string[] = []
  let current = ''
  s.points.forEach((v, i) => {
    if (v === null) {
      if (current) segments.push(current)
      current = ''
      return
    }
    current += `${current ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
  })
  if (current) segments.push(current)
  const line = segments.join(' ')
  const lastSeg = segments.at(-1)
  const area = lastSeg ? `${lastSeg} L${x(s.points.length - 1).toFixed(1)},${H} L${(lastSeg.match(/^M([\d.]+)/)?.[1] ?? '0')},${H} Z` : ''
  const hv = hover !== null ? s.points[hover] : null

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = svgRef.current?.getBoundingClientRect()
    if (!r) return
    const i = Math.round(((e.clientX - r.left) / r.width) * (HISTORY - 1)) - offset
    setHover(i >= 0 && i < s.points.length ? i : null)
  }

  return (
    <div className="monitor-card">
      <div className="monitor-head">
        <span className="monitor-title">{s.title}</span>
        <span className="monitor-value">{hover !== null ? (hv !== null && hv !== undefined ? s.format(hv) : '—') : s.value}</span>
      </div>
      <svg
        ref={svgRef}
        className="monitor-chart"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${s.title}: ${s.value}`}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} className="monitor-baseline" />
        {area && <path d={area} className="monitor-area" />}
        {line && <path d={line} className="monitor-line" vectorEffect="non-scaling-stroke" />}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} className="monitor-cursor" vectorEffect="non-scaling-stroke" />}
      </svg>
      <span className="monitor-detail">{hover !== null ? t('monitor.secondsAgo', { count: s.points.length - 1 - hover }) : s.detail}</span>
    </div>
  )
}
