import { useState } from 'react'
import { display } from './api'
import type { Comparison, StatisticsResult } from './domain'

export type Medium = 'PCA' | 'MCA'
export type PlotKind = 'paired' | 'qq' | 'difference' | 'spearman'
export const OUTCOMES: Record<Medium, string> = { PCA: 'Total plate count', MCA: 'Presumptive coliform count' }

type Point = { x: number; y: number; label: string }
type Series = { key: number; points: Point[]; trend?: 'up' | 'down' | 'level' }

const between = (minimum: number, maximum: number, n: number) =>
  Array.from({ length: n + 1 }, (_, index) => minimum + (maximum - minimum) * index / n)

function bounds(values: number[], includeZero = false): [number, number] {
  const smallest = Math.min(...values, ...(includeZero ? [0] : []))
  const largest = Math.max(...values, ...(includeZero ? [0] : []))
  const spread = largest - smallest
  const padding = spread ? spread * 0.12 : 0.5
  return [smallest - padding, largest + padding]
}

export function matchedValues(stats: StatisticsResult, medium: Medium) {
  return stats.pairs.flatMap(pair => {
    const morning = pair.AM?.[medium].log
    const afternoon = pair.PM?.[medium].log
    return pair.eligibility[medium] && morning != null && afternoon != null
      ? [{ stall: pair.stall, morning, afternoon, change: pair.differences[medium] ?? afternoon - morning }]
      : []
  })
}

function seriesFor(stats: StatisticsResult, medium: Medium, kind: PlotKind): Series[] {
  const values = matchedValues(stats, medium)
  if (kind === 'paired') return values.map(row => ({
    key: row.stall, trend: row.change > 0 ? 'up' : row.change < 0 ? 'down' : 'level',
    points: [
      { x: 0, y: row.morning, label: 'Stall ' + row.stall + ' · Morning ' + row.morning.toFixed(2) },
      { x: 1, y: row.afternoon, label: 'Stall ' + row.stall + ' · Afternoon ' + row.afternoon.toFixed(2) },
    ],
  }))
  if (kind === 'difference') return values.map(row => ({
    key: row.stall, trend: row.change > 0 ? 'up' : row.change < 0 ? 'down' : 'level',
    points: [{ x: row.stall, y: row.change, label: 'Stall ' + row.stall + ' · Change ' + row.change.toFixed(2) }],
  }))
  if (kind === 'qq') return [{ key: 0, points: stats.paired[medium].assumptions.qq.map(([x, y]) =>
    ({ x, y, label: 'Expected ' + x.toFixed(2) + ' · observed ' + y.toFixed(2) })) }]
  return stats.spearman[medium].points.map(row => ({
    key: row.stall, points: [{ x: row.score, y: row.load, label: 'Stall ' + row.stall + ' · sanitation score ' + row.score + ' · load ' + row.load.toFixed(2) }],
  }))
}

function referenceLine(points: Point[]) {
  const meanX = points.reduce((sum, point) => sum + point.x, 0) / points.length
  const meanY = points.reduce((sum, point) => sum + point.y, 0) / points.length
  const xSpread = points.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0)
  if (!xSpread) return null
  const slope = points.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) / xSpread
  return (x: number) => meanY + slope * (x - meanX)
}

const captions: Record<PlotKind, string> = {
  paired: 'Each line connects two samples from the same stall. An upward line means the afternoon estimate was higher.',
  qq: 'The points show the observed differences. A roughly straight pattern is consistent with a normal distribution.',
  difference: 'Each dot is one stall. Values above zero mean the afternoon estimate was higher.',
  spearman: 'Each dot is one stall. The load is the average of its two log-scale estimates.',
}

export function ResearchPlot({ stats, medium, kind }: { stats: StatisticsResult; medium: Medium; kind: PlotKind }) {
  const [selection, setSelection] = useState(0)
  const series = seriesFor(stats, medium, kind)
  const points = series.flatMap(entry => entry.points)
  if (!points.length) return <p className="small muted">There are too few eligible observations for this plot.</p>
  const paired = kind === 'paired'
  const selected = series.find(entry => entry.key === selection)
  const [minY, maxY] = bounds(points.map(point => point.y), kind === 'difference')
  const [minX, maxX] = paired ? [-0.22, 1.22] : bounds(points.map(point => point.x))
  const x = (value: number) => 47 + (value - minX) / (maxX - minX) * 287
  const y = (value: number) => 172 - (value - minY) / (maxY - minY) * 146
  const fit = kind === 'qq' ? referenceLine(points) : null
  const from = points[0].x, to = points[points.length - 1].x
  const uniqueX = [...new Set(points.map(point => point.x))].sort((a, b) => a - b)
  const ticks = kind === 'qq' ? between(Math.ceil(minX), Math.floor(maxX), 2) : uniqueX
  const axis = kind === 'qq' ? 'Expected normal quantile' : kind === 'spearman' ? 'Sanitation score' : kind === 'paired' ? '' : 'Stall'
  const vertical = kind === 'qq' || kind === 'difference' ? 'Afternoon − morning (log₁₀ CFU/g)' : 'Bacterial load (log₁₀ CFU/g)'
  return <figure className="stat-figure">
    <div className="stat-figure-top"><span className="small muted">{vertical}</span>
      {paired && <label className="small actions">Highlight stall<select value={selected?.key || 0} onChange={event => setSelection(Number(event.target.value))}>
        <option value={0}>All stalls</option>{series.map(entry => <option key={entry.key} value={entry.key}>Stall {entry.key}</option>)}
      </select></label>}
    </div>
    <svg viewBox="0 0 360 213" className="stat-plot" role="img" aria-label={OUTCOMES[medium] + ' · ' + (
      paired ? 'Morning and afternoon by stall' : kind === 'qq' ? 'Normal Q–Q plot' : kind === 'difference' ? 'Difference by stall' : 'Sanitation and bacterial load')}>
      {between(minY, maxY, 4).map(tick => <g key={tick}>
        <line x1={47} x2={334} y1={y(tick)} y2={y(tick)} className="stat-grid-line" />
        <text x={41} y={y(tick) + 4} textAnchor="end">{tick.toFixed(1)}</text>
      </g>)}
      <path d="M47 26 V172 H334" className="stat-axis" />
      {kind === 'difference' && <line x1={47} x2={334} y1={y(0)} y2={y(0)} className="stat-reference" />}
      {fit && <line x1={x(from)} y1={y(fit(from))} x2={x(to)} y2={y(fit(to))} className="stat-reference" />}
      {series.map(entry => <g key={entry.key} data-trend={entry.trend || 'level'}
        className={selected && selected !== entry ? 'stat-series subdued' : 'stat-series'} data-highlighted={selected === entry}>
        {paired && <line x1={x(0)} y1={y(entry.points[0].y)} x2={x(1)} y2={y(entry.points[1].y)}>
          <title>{'Stall ' + entry.key + ' · ' + entry.points[0].y.toFixed(2) + ' to ' + entry.points[1].y.toFixed(2)}</title>
        </line>}
        {entry.points.map((point, index) => <circle key={index} cx={x(point.x)} cy={y(point.y)} r={selected === entry ? 4.6 : 3.6}>
          <title>{point.label}</title>
        </circle>)}
      </g>)}
      {ticks.map(tick => <text key={tick} x={x(tick)} y={190} textAnchor="middle">{paired ? tick === 0 ? 'Morning' : 'Afternoon' : display(tick)}</text>)}
      {axis && <text x={189} y={207} textAnchor="middle">{axis}</text>}
    </svg>
    <figcaption className="small muted">{captions[kind]}</figcaption>
    {paired && selected && <p className="small" aria-live="polite">{'Stall ' + selected.key + ' · ' +
      selected.points[0].y.toFixed(2) + ' morning, ' + selected.points[1].y.toFixed(2) + ' afternoon (log₁₀ CFU/g).'}</p>}
  </figure>
}

export function ConfidencePlot({ comparison, level }: { comparison: Comparison; level: number }) {
  const { mean_difference: mean, ci_low: low, ci_high: high } = comparison
  if (mean === null || low === null || high === null) return <p className="small muted">The confidence interval could not be estimated for these pairs.</p>
  const [min, max] = bounds([low, high], true)
  const x = (value: number) => 32 + (value - min) / (max - min) * 295
  return <figure className="stat-figure confidence-figure">
    <svg viewBox="0 0 360 118" className="stat-plot" role="img" aria-label={level + '% confidence interval from ' + low.toFixed(2) + ' to ' + high.toFixed(2)}>
      <line x1={x(0)} x2={x(0)} y1={21} y2={78} className="stat-reference" />
      <line x1={x(low)} x2={x(high)} y1={50} y2={50} className="interval-mark" />
      {[low, high].map(value => <line key={value} x1={x(value)} x2={x(value)} y1={42} y2={58} className="interval-mark" />)}
      <circle cx={x(mean)} cy={50} r={5.5} className="interval-point" />
      {[low, high].map(value => <text key={value} x={x(value)} y={36} textAnchor="middle">{value.toFixed(2)}</text>)}
      <text x={x(0)} y={94} textAnchor="middle">0 · No change</text>
      <text x={180} y={113} textAnchor="middle">Mean change in log₁₀ CFU/g</text>
    </svg>
    <figcaption className="small muted">The dot is the estimated average change. The line shows its {level}% confidence interval under the paired t-test assumptions.</figcaption>
  </figure>
}
