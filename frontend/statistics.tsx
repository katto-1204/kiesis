import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CircleHelp, Link2, ShieldCheck } from 'lucide-react'
import { api, display, post, type Evidence } from './api'
import type { Comparison, StatisticsResult } from './domain'
import { ApprovalDialog, type Approval } from './approval'
import type { Screens } from './research'
import { EvidenceLinks, Grid, Heading, LoadingState, Modal, Notice, Panel, Tabs, Tag, type OpenEvidence } from './ui'
import { ConfidencePlot, OUTCOMES, ResearchPlot, matchedValues, type Medium, type PlotKind } from './statistics-plots'

const SECTIONS = ['Readiness', 'Paired comparisons', 'Assumptions', 'Correlation', 'Tables', 'Figures', 'Analysis history'] as const
const GUIDE_SECTIONS = ['Pairs', 'Read the numbers', 'Check reliability'] as const
const decimal = (number: number | null, digits = 2) => number === null ? '—' : number.toFixed(digits)
const pValue = (number: number | null) => number === null ? '—' : number < 0.0001 ? '<0.0001' : number.toFixed(4)
const signed = (number: number | null) => number !== null && number > 0 ? '+' + decimal(number) : decimal(number)
const confidence = (stats: StatisticsResult) => typeof stats.plan.alpha === 'number'
  ? Number(((1 - stats.plan.alpha) * 100).toFixed(2)) : 95

export function Statistics({ state, files, startJob, go, open }: Screens) {
  const [tab, setTab] = useState<(typeof SECTIONS)[number]>('Readiness')
  const [medium, setMedium] = useState<Medium>('PCA')
  const [guide, setGuide] = useState(false)
  const [error, setError] = useState('')
  const [approval, setApproval] = useState<Approval | null>(null)
  const [runId, setRunId] = useState('')
  const stats = state.snapshot.statistics
  const history = useQuery({ queryKey: ['history', state.audit], enabled: tab === 'Analysis history', queryFn: () =>
    api<{ id: string; updated: string; input_hash: string; active: number; analysis_status: string }[]>('/statistics/history') })
  const runDetails = useQuery({ queryKey: ['run', runId, state.audit], enabled: !!runId,
    queryFn: () => api<{ results: StatisticsResult; current: boolean }>('/statistics/history/' + runId) })
  async function run(final = false) {
    setError('')
    try { startJob((await post<{ job: string }>('/statistics/run?final=' + final)).job) }
    catch (failure) { setError((failure as Error).message) }
  }
  if (!stats) return <Heading title="Statistics">Import the selected workbook to calculate preliminary results.</Heading>
  const comparison = stats.paired[medium]
  const preliminary = state.stale || stats.status !== 'Approved'
  const source = files.find(file => file.active && file.role === 'dataset')
  return <>
    <div className="stat-page-header">
      <Heading title="Statistics">Compare morning and afternoon samples from the same stall.</Heading>
      <div className="actions">
        <Tag text={state.stale ? 'Previous results' : preliminary ? 'Preliminary results' : 'Approved results'} tone={preliminary ? 'warn' : 'good'} />
        <button className="btn" onClick={() => setGuide(true)}><CircleHelp size={17} /> How to read these results</button>
      </div>
    </div>
    {error && <Notice tone="danger">{error}</Notice>}
    <div className="stat-workbench">
      <aside className="panel stat-settings" aria-label="Analysis controls">
        <label className="field">Outcome<select value={medium} onChange={event => setMedium(event.target.value as Medium)}>
          <option value="PCA">Total plate count (TPC)</option><option value="MCA">Presumptive coliform count</option>
        </select></label>
        <nav aria-label="Statistical output" className="stat-nav">
          {SECTIONS.map(section => <button key={section} type="button" onClick={() => setTab(section)}
            aria-current={section === tab ? 'true' : undefined}>
            <span>{section}</span>{section === tab && <ArrowRight size={14} aria-hidden />}
          </button>)}
        </nav>
      </aside>
      <div className="stat-output stack">
        {tab === 'Readiness' && <>
          <Panel className="stack stat-first-read" tour="statistics-readiness">
            <div className="stat-first-heading"><strong className="stat-readiness-icon"><ShieldCheck size={21} aria-hidden /></strong>
              <div><h2>What the data can tell you</h2><p>{state.stale ? 'The files have changed. Wait for the new check before interpreting these results.' :
                preliminary ? 'Lab records, counting rules, and the analysis plan need review before using these results in the final thesis.' :
                  'The laboratory, dataset, and statistical plan have documented approval.'}</p></div>
            </div>
            <p className="small muted">The workbook contains {stats.samples.length} meat samples. {stats.paired.PCA.n} stalls have both morning and afternoon estimates for total plate count. {stats.paired.MCA.n} have both estimates for presumptive coliform count.</p>
            {source && !state.stale && <p className="small muted stat-source">Analysis workbook <button className="btn text" onClick={() => open({ file: source.id, locator: '' })}>{source.name}</button></p>}
            <details className="small muted"><summary>Check approval status</summary><ul className="list-disc pl-5 mt-2">
              <li>Laboratory results {stats.lab_approved ? 'approved' : 'awaiting review'}</li>
              <li>Dataset {stats.data_approved ? 'approved' : 'awaiting approval'}</li>
              <li>Statistical methods {stats.plan_approved ? 'approved' : 'awaiting approval'}</li>
            </ul></details>
            <div className="actions">{stats.blockers.length > 0 && <button className="btn primary" onClick={() => go('Roadmap')}>See what needs review</button>}
              <button className="btn" disabled={!stats.samples.length} onClick={() => void run()}>Recalculate results</button>
              <button className="btn" onClick={() => setApproval({ kind: 'analysis_plan', target: 'paired', title: 'Approve analysis plan' })}>Review statistical methods</button>
              {!preliminary && <button className="btn" onClick={() => void run(true)}>Run final analysis</button>}</div>
          </Panel>
          <Panel className="stack stat-chart-panel">
            <Summary comparison={comparison} />
            <p className="small muted">Average change is afternoon minus morning. Positive values mean the afternoon estimate was higher on average.</p>
            <ResearchPlot key={medium} stats={stats} medium={medium} kind="paired" />
            <div className="actions"><button className="btn" onClick={() => setTab('Paired comparisons')}>Read the result <ArrowRight size={15} /></button>
              <button className="btn text" onClick={() => setTab('Assumptions')}>Check the assumptions <ArrowRight size={15} /></button></div>
          </Panel>
          {comparison.excluded.length > 0 && <Exclusions comparison={comparison} stats={stats} medium={medium} open={open} />}
        </>}
        {tab === 'Paired comparisons' && <PairedOutput stats={stats} medium={medium} open={open} />}
        {tab === 'Assumptions' && <Assumptions stats={stats} medium={medium} />}
        {tab === 'Correlation' && <Correlation stats={stats} medium={medium} />}
        {tab === 'Tables' && stats.tables.map(table => <ThesisTable key={table.number} table={table} />)}
        {tab === 'Figures' && <FigurePanel key={medium} stats={stats} medium={medium} />}
        {tab === 'Analysis history' && <Panel title="Analysis history">
          {history.isError && <Notice tone="danger">{history.error.message}</Notice>}
          {history.isPending && <LoadingState label="Loading analysis history…" compact />}
          {history.data && <Grid columns={['Run', 'Completed', 'Status']} rows={history.data.map(row => [
            <button className="btn text mono" onClick={() => setRunId(row.id)}>{row.id.slice(0, 12)}</button>,
            new Date(row.updated).toLocaleString(), row.active ? row.analysis_status : 'Previous run'])} />}
        </Panel>}
      </div>
    </div>
    {runId && <Modal title={'Analysis ' + runId.slice(0, 12)} onClose={() => setRunId('')}>
      {runDetails.isError && <Notice tone="danger">{runDetails.error.message}</Notice>}
      {runDetails.isPending && <LoadingState label="Opening statistical results…" compact />}
      {runDetails.data && <><Tag text={runDetails.data.current && !state.stale ? 'Current analysis' : 'Previous analysis'} />
        <p className="small">Dataset <code>{runDetails.data.results.dataset_hash.slice(0, 16)}</code></p>
        <ThesisTable table={runDetails.data.results.tables[4]} /></>}
    </Modal>}
    {approval && <ApprovalDialog item={approval} audit={state.audit} files={files} startJob={startJob} close={() => setApproval(null)} />}
    {guide && <ReadingGuide stats={stats} medium={medium} close={() => setGuide(false)} />}
  </>
}

function shortEvidence(refs: Evidence[], label: string) {
  const ref = refs[0]
  return ref ? [{ ...ref, label }] : []
}

function Exclusions({ comparison, stats, medium, open }: { comparison: Comparison; stats: StatisticsResult; medium: Medium; open: OpenEvidence }) {
  return <Panel title="Which stalls were left out?" className="stack">
    <p className="small muted">{comparison.excluded.length} {comparison.excluded.length === 1 ? 'stall lacks' : 'stalls lack'} a numerical estimate for one or both periods. The paired test uses complete pairs only.</p>
    <Grid columns={['Stall', 'Why it was left out', 'Evidence']} rows={comparison.excluded.map(item => {
      const pair = stats.pairs.find(row => row.stall === item.stall)
      const refs = [pair?.AM, pair?.PM].flatMap(sample => sample?.[medium].log == null ? sample?.[medium].evidence || [] : [])
      return ['Stall ' + item.stall, item.reason.replace('PM:', 'Afternoon:').replace('AM:', 'Morning:'),
        <EvidenceLinks items={shortEvidence(refs, 'Open readings')} open={open} />]
    })} />
    {comparison.excluded.some(item => /Above range/i.test(item.reason)) &&
      <p className="small">An above-range reading can indicate a high count. Leaving it out can affect the comparison, so the result applies to the stalls with usable estimates for both periods.</p>}
  </Panel>
}

function PairedOutput({ stats, medium, open }: { stats: StatisticsResult; medium: Medium; open: OpenEvidence }) {
  const result = stats.paired[medium]
  const level = confidence(stats)
  const pairs = matchedValues(stats, medium)
  const adjusted = result.holm_p ?? stats.tables.find(table => table.number === 5)?.rows.find(row => row[0] === medium)?.[8]
  const direction = result.mean_difference === null ? 'There are no complete pairs.' : result.mean_difference > 0
    ? 'Afternoon estimates were higher on average across the included stalls.' : result.mean_difference < 0
      ? 'Afternoon estimates were lower on average across the included stalls.' : 'The average estimates were the same across the included stalls.'
  return <>
    <Panel title="Morning compared with afternoon" className="stack">
      <p>{direction}</p>
      <p className="small muted">Only stalls with usable estimates in both periods are included. Plate replicates are not counted as separate stalls.</p>
      <Summary comparison={result} />
      <ResearchPlot key={medium} stats={stats} medium={medium} kind="paired" />
    </Panel>
    <Panel title="Estimate and uncertainty" className="stack">
      <ConfidencePlot comparison={result} level={level} />
      {result.mean_difference !== null && <p className="small muted">A change of 1 log₁₀ unit is a tenfold change. Here the afternoon-to-morning geometric mean ratio is about {decimal(10 ** result.mean_difference, 1)}× across these {result.n} stalls.</p>}
    </Panel>
    <Panel title="Paired test output" className="stack">
      <Grid columns={['Period', 'n', 'Mean log₁₀ CFU/g', 'Standard deviation']} rows={[
        ['Morning', result.am.n, decimal(result.am.mean), decimal(result.am.sd)],
        ['Afternoon', result.pm.n, decimal(result.pm.mean), decimal(result.pm.sd)],
      ]} />
      <Grid columns={['Test', 'Statistic', 'df', 'Raw p', 'Holm-adjusted p']} rows={[
        ['Paired t-test', decimal(result.t, 3), display(result.df), pValue(result.p), pValue(typeof adjusted === 'number' ? adjusted : null)],
        ['Wilcoxon signed-rank (sensitivity)', decimal(result.wilcoxon), '—', pValue(result.wilcoxon_p), '—'],
      ]} />
      <p className="small muted">The paired effect size d<sub>z</sub> is {decimal(result.d_z)}. The {level}% interval shown above is unadjusted. The Holm column adjusts the paired t-test p-values when multiple main outcomes are evaluated together.</p>
    </Panel>
    {result.excluded.length > 0 && <Exclusions comparison={result} stats={stats} medium={medium} open={open} />}
    <Panel title="Paired values and evidence"><Grid columns={['Stall', 'Morning', 'Afternoon', 'Change', 'Evidence']} rows={pairs.map(row => {
      const pair = stats.pairs.find(item => item.stall === row.stall)
      const evidence = [...shortEvidence(pair?.AM?.[medium].evidence || [], 'Morning readings'), ...shortEvidence(pair?.PM?.[medium].evidence || [], 'Afternoon readings')]
      return ['Stall ' + row.stall, decimal(row.morning), decimal(row.afternoon), signed(row.change), <EvidenceLinks items={evidence} open={open} />]
    })} /></Panel>
  </>
}

function Summary({ comparison }: { comparison: Comparison }) {
  return <dl className="stat-summary">
    <div><dt>Complete stall pairs</dt><dd>{comparison.n}</dd></div>
    <div><dt>Average change</dt><dd>{signed(comparison.mean_difference)} <small>log₁₀ CFU/g</small></dd></div>
    <div><dt>Raw p-value</dt><dd>{pValue(comparison.p)}</dd></div>
  </dl>
}

function Assumptions({ stats, medium }: { stats: StatisticsResult; medium: Medium }) {
  const result = stats.paired[medium]
  const checks = result.assumptions
  return <>
    <Panel title="Do the paired differences look unusual?" className="stack">
      <p className="small">The t-test uses the afternoon-minus-morning differences. Look for an approximately straight pattern in the Q–Q plot and inspect any unusual stall differences.</p>
      <ResearchPlot stats={stats} medium={medium} kind="qq" />
      <Grid columns={['Stall pairs', 'Shapiro–Wilk W', 'Normality p', 'Zero differences', 'Tied ranks']}
        rows={[[result.n, decimal(checks.shapiro_w, 3), pValue(checks.shapiro_p), checks.zeros, checks.ties]]} />
      <p className="small muted">Shapiro–Wilk has limited power with {result.n} pairs. A large p-value provides little reassurance about normality on its own.</p>
    </Panel>
    <Panel title="Check each stall’s difference" className="stack">
      <ResearchPlot stats={stats} medium={medium} kind="difference" />
      {checks.outliers.length > 0 && <Notice tone="warn">Unusual difference flagged for {checks.outliers.map(stall => 'Stall ' + stall).join(', ')}. Check the original readings and note the finding before deciding how to report the analysis.</Notice>}
      {stats.shared_dates.length > 0 && <Notice tone="warn">Several stalls share sampling dates. Paired comparisons assume the differences are independent across stalls, so review whether shared conditions could have affected them.</Notice>}
      <p className="small muted">Wilcoxon signed-rank is a sensitivity check. It uses the ranks of the differences and still relies on assumptions, including symmetry for a location interpretation.</p>
    </Panel>
  </>
}

function Correlation({ stats, medium }: { stats: StatisticsResult; medium: Medium }) {
  const result = stats.spearman[medium]
  return <Panel title="Sanitation score and bacterial load" className="stack">
    <Tag text="Exploratory" />
    <ResearchPlot stats={stats} medium={medium} kind="spearman" />
    <Grid columns={['Stalls', 'Spearman ρ', 'Permutation p', 'Method']} rows={[
      [result.n, decimal(result.rho), pValue(result.p), result.mode],
    ]} />
    <p className="small muted">Spearman ρ describes how the rankings of sanitation scores and bacterial load move together. These few stalls provide an exploratory association. Shared conditions can also affect whether it is reasonable to permute stall labels.</p>
  </Panel>
}

function ReadingGuide({ stats, medium, close }: { stats: StatisticsResult; medium: Medium; close: () => void }) {
  const [tab, setTab] = useState<(typeof GUIDE_SECTIONS)[number]>('Pairs')
  const result = stats.paired[medium]
  return <Modal title="How to read these results" onClose={close} wide>
    <Tabs values={GUIDE_SECTIONS} value={tab} onChange={setTab} />
    {tab === 'Pairs' && <div className="stack">
      <div className="stat-pair-diagram" aria-label="Morning sample paired by stall with afternoon sample">
        <strong>Morning sample</strong><span className="stat-pair-link"><Link2 size={21} aria-hidden />Same stall</span><strong>Afternoon sample</strong>
      </div>
      <p className="small">Each stall contributes one pair when both measurements are usable. Lab plates help estimate each sample’s bacterial load. The test uses the {result.n} complete stall pairs for {OUTCOMES[medium].toLowerCase()}.</p>
      <ResearchPlot stats={stats} medium={medium} kind="paired" />
    </div>}
    {tab === 'Read the numbers' && <div className="stack stat-guide-terms">
      <div><h3>Average difference</h3><p>Afternoon minus morning on the log scale. A positive value means the afternoon estimate was higher on average. One log unit represents a tenfold change.</p></div>
      <div><h3>Confidence interval</h3><p>Shows how precisely the average difference was estimated under the method’s assumptions. The zero line represents no average change.</p>
        <ConfidencePlot comparison={result} level={confidence(stats)} /></div>
      <div><h3>p-value</h3><p>Measures how unusual a result at least this extreme would be if there were no average difference and the test assumptions held. The Holm-adjusted value accounts for testing multiple main outcomes.</p></div>
    </div>}
    {tab === 'Check reliability' && <div className="stack stat-guide-terms">
      <div><h3>Check the measurements first</h3><p>Confirm the lab records, counting rules, and which observations can be quantified. A precise calculation still depends on these decisions.</p></div>
      <div><h3>Review the assumptions</h3><p>Look at the Q–Q plot and individual differences in Assumptions. With few stalls, normality checks have limited power. Consider whether stalls sampled on the same date had shared conditions.</p></div>
      <div><h3>Keep the study design in mind</h3><p>Different morning and afternoon meat samples are matched by stall. The comparison describes selling periods. It cannot establish why bacterial counts differed.</p></div>
    </div>}
  </Modal>
}

function ThesisTable({ table }: { table: StatisticsResult['tables'][number] }) {
  return <Panel title={'Table ' + table.number + ' · ' + table.title}><Grid columns={table.columns}
    rows={table.rows.map(row => row.map(value => Array.isArray(value) ? value.map(display).join('–') : display(value)))} /></Panel>
}

function FigurePanel({ stats, medium }: { stats: StatisticsResult; medium: Medium }) {
  const [kind, setKind] = useState<PlotKind>('paired')
  const [exportKind, setExportKind] = useState('paired')
  const [download, setDownload] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function generate(format: string) {
    setBusy(true); setError(''); setDownload('')
    try { setDownload((await post<{ download: string }>('/reports/generate', { kind: 'figure', figure: exportKind, format, medium })).download) }
    catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  return <Panel title="Research figures" className="stack">
    <div className="actions"><label className="field">Plot<select value={kind} onChange={event => setKind(event.target.value as PlotKind)}>
        <option value="paired">Paired plot</option><option value="qq">Q–Q plot</option><option value="difference">Paired differences</option><option value="spearman">Stall correlation</option>
      </select></label></div>
    <ResearchPlot key={kind} stats={stats} medium={medium} kind={kind} />
    <div className="actions"><label className="field">Publication figure<select value={exportKind} onChange={event => { setExportKind(event.target.value); setDownload('') }}>
      {Object.entries({ paired: 'Paired plot', qq: 'Q–Q plot', difference: 'Paired differences', box: 'Bacterial load box plot',
        spearman: 'Stall correlation', sensory: 'Organoleptic scores', sanitary: 'Sanitary compliance', temperature: 'Air temperature',
        humidity: 'Relative humidity', inventory: 'Plate reconciliation', validation: 'Issue summary' }).map(([key, name]) =>
        <option key={key} value={key}>{name}</option>)}</select></label>
      <button className="btn" disabled={busy} onClick={() => void generate('png')}>Generate PNG</button>
      <button className="btn" disabled={busy} onClick={() => void generate('svg')}>Generate SVG</button>
      {download && <a className="btn primary" href={download}>Download figure</a>}</div>
    {error && <Notice tone="danger">{error}</Notice>}
  </Panel>
}
