import { useState } from 'react'
import { display } from './api'
import type { Comparison, StatisticsResult } from './domain'

export type Medium = 'PCA' | 'MCA'
export type PlotKind = 'paired' | 'qq' | 'difference' | 'spearman'
export const OUTCOMES: Record<Medium, string> = { PCA: 'Total plate count', MCA: 'Presumptive coliform count' }

type Point = { x: number; y: number; label: string }
type Series = { key: number; points: Point[]; trend?: 'up' | 'down' | 'level' }

function axisTicks(minimum: number, maximum: number, sections = 4) {
  const interval = (maximum - minimum) / sections
  const scale = 10 ** Math.floor(Math.log10(interval))
  const step = ([1, 2, 2.5, 5, 10].find(size => size >= interval / scale) ?? 10) * scale
  const start = Math.ceil(minimum / step)
  const end = Math.floor(maximum / step)
  return Array.from({ length: end - start + 1 }, (_, index) => Number(((start + index) * step).toPrecision(10)))
}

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
  paired: 'Select a stall to see its exact values. The chart shows stalls with a usable estimate in both periods.',
  qq: 'Look for dots that roughly follow the dashed line. Bends and isolated dots are worth checking.',
  difference: 'Dots above the dashed line show a higher afternoon estimate. Dots below it show a lower one.',
  spearman: 'An upward pattern means stalls with higher sanitary scores tended to have higher measured loads. A downward pattern means the reverse.',
}

const chartTitles: Record<PlotKind, string> = {
  paired: 'Morning and afternoon, paired by stall',
  qq: 'Check the distribution of paired differences',
  difference: 'Change from morning to afternoon by stall',
  spearman: 'Sanitary score and bacterial load',
}

function DirectionLegend({ series }: { series: Series[] }) {
  const directions = [
    { key: 'up', label: 'Afternoon higher' },
    { key: 'down', label: 'Afternoon lower' },
    { key: 'level', label: 'No difference' },
  ] as const
  return <div className="stat-direction-legend" role="group" aria-label="Direction of paired changes">
    {directions.map(({ key, label }) => <span className="stat-direction-item" key={key}>
      <span className="stat-direction-mark" data-trend={key} aria-hidden />
      {label} ({series.filter(entry => entry.trend === key).length})
    </span>)}
  </div>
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
  const ticks = kind === 'qq' || uniqueX.length > 10 ? axisTicks(minX, maxX) : uniqueX
  const axis = kind === 'qq' ? 'Expected normal quantile' : kind === 'spearman' ? 'Sanitary score' : kind === 'paired' ? 'Selling period' : 'Stall'
  const vertical = kind === 'qq' ? 'Observed paired difference (log₁₀ CFU/g)'
    : kind === 'difference' ? 'Afternoon − morning (log₁₀ CFU/g)'
      : kind === 'spearman' ? 'Average bacterial load (log₁₀ CFU/g)' : 'Bacterial load (log₁₀ CFU/g)'
  const n = kind === 'spearman' ? stats.spearman[medium].n : stats.paired[medium].n
  const countLabel = kind === 'qq'
    ? n === 1 ? 'paired difference' : 'paired differences'
    : n === 1 ? 'stall' : 'stalls'
  const countDescription = kind === 'qq' ? 'Each dot is one paired difference.'
    : kind === 'spearman' ? 'Each dot is one stall.'
      : kind === 'paired' ? 'Each line joins that stall’s morning and afternoon values.'
        : 'Each dot is one stall’s afternoon-minus-morning change.'
  const valueTicks = axisTicks(minY, maxY)
  return <figure className="stat-figure">
    <header className="stat-chart-heading">
      <h3>{chartTitles[kind]}</h3>
      <p className="small muted">{n} {countLabel} shown · {countDescription}</p>
      {(kind === 'paired' || kind === 'difference') && <DirectionLegend series={series} />}
    </header>
    <div className="stat-plot-frame">
      <div className="stat-figure-top"><span className="small muted">{vertical}</span>
        {paired && <label className="small actions">Highlight stall<select value={selected?.key || 0} onChange={event => setSelection(Number(event.target.value))}>
          <option value={0}>All stalls</option>{series.map(entry => <option key={entry.key} value={entry.key}>Stall {entry.key}</option>)}
        </select></label>}
      </div>
      <svg viewBox="0 16 360 197" className="stat-plot" role="img" aria-label={chartTitles[kind] + ' · ' + OUTCOMES[medium] + ' · ' + n + ' ' + countLabel}>
      {valueTicks.map(tick => <g key={tick}>
        <line x1={47} x2={334} y1={y(tick)} y2={y(tick)} className="stat-grid-line" />
        <text x={41} y={y(tick) + 3} textAnchor="end">{display(tick)}</text>
      </g>)}
      <path d="M47 26 V172 H334" className="stat-axis" />
      {kind === 'difference' && <line x1={47} x2={334} y1={y(0)} y2={y(0)} className="stat-reference" />}
      {fit && <line x1={x(from)} y1={y(fit(from))} x2={x(to)} y2={y(fit(to))} className="stat-reference" />}
      {series.map(entry => <g key={entry.key} data-trend={entry.trend || 'neutral'}
        className={selected && selected !== entry ? 'stat-series subdued' : 'stat-series'} data-highlighted={selected === entry}>
        {paired && <line x1={x(0)} y1={y(entry.points[0].y)} x2={x(1)} y2={y(entry.points[1].y)}>
          <title>{'Stall ' + entry.key + ' · ' + entry.points[0].y.toFixed(2) + ' to ' + entry.points[1].y.toFixed(2)}</title>
        </line>}
        {entry.points.map((point, index) => <circle key={index} cx={x(point.x)} cy={y(point.y)} r={selected === entry ? 4.6 : 3.6}>
          <title>{point.label}</title>
        </circle>)}
      </g>)}
      {ticks.map(tick => <text key={tick} className={paired ? 'stat-period-label' : undefined} x={x(tick)} y={190} textAnchor="middle">{paired ? tick === 0 ? 'Morning' : 'Afternoon' : display(tick)}</text>)}
      {axis && <text x={189} y={207} textAnchor="middle">{axis}</text>}
      </svg>
    </div>
    <figcaption className="small muted">{captions[kind]}</figcaption>
    {paired && <div aria-live="polite">{selected && <p className="small stat-stall-result">{'Stall ' + selected.key + ' · ' +
      selected.points[0].y.toFixed(2) + ' morning → ' + selected.points[1].y.toFixed(2) + ' afternoon (log₁₀ CFU/g).'}</p>}</div>}
  </figure>
}

export function ConfidencePlot({ comparison, level }: { comparison: Comparison; level: number }) {
  const { mean_difference: mean, ci_low: low, ci_high: high } = comparison
  if (mean === null || low === null || high === null) return <p className="small muted">The confidence interval could not be estimated for these pairs.</p>
  const [min, max] = bounds([low, high], true)
  const x = (value: number) => 32 + (value - min) / (max - min) * 295
  const ends = [...new Set([low, high])]
  const crossesZero = low <= 0 && high >= 0
  return <figure className="stat-figure confidence-figure">
    <h3>Average afternoon-minus-morning change</h3>
    <p className="small muted">Estimate: {mean.toFixed(2)} log₁₀ CFU/g · {level}% confidence interval: {low.toFixed(2)} to {high.toFixed(2)}.</p>
    <div className="stat-plot-frame"><svg viewBox="0 0 360 94" className="stat-plot" role="img" aria-label={level + '% confidence interval from ' + low.toFixed(2) + ' to ' + high.toFixed(2)}>
      <rect x={32} y={24} width={x(0) - 32} height={40} className="interval-negative" />
      <rect x={x(0)} y={24} width={327 - x(0)} height={40} className="interval-positive" />
      <line x1={x(0)} x2={x(0)} y1={18} y2={69} className="stat-reference" />
      <line x1={x(low)} x2={x(high)} y1={45} y2={45} className="interval-mark" />
      {ends.map(value => <line key={value} x1={x(value)} x2={x(value)} y1={38} y2={52} className="interval-mark" />)}
      <circle cx={x(mean)} cy={45} r={5.5} className="interval-point" />
      {x(high) - x(low) > 42 && ends.map(value => <text key={value} x={x(value)} y={17} textAnchor="middle">{value.toFixed(2)}</text>)}
      <text x={x(0)} y={85} textAnchor="middle">0 · No change</text>
    </svg></div>
    <figcaption className="small muted">The dot is the estimate. The line is its {level}% confidence interval, which {crossesZero ? 'includes zero' : 'lies entirely ' + (low > 0 ? 'above' : 'below') + ' zero'} under the paired t-test assumptions.</figcaption>
  </figure>
}
