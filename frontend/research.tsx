import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Calculator, ChevronRight, ClipboardCheck, Database, Eye, EyeOff, FileSpreadsheet, FileText, FlaskConical,
  GraduationCap, LayoutGrid, ListChecks, Map as MapIcon, RotateCw, Table2, Thermometer, Upload } from 'lucide-react'
import { api, display, post, type Evidence, type ExtractedSource, type Passage, type PassageAnnotation, type ResearchProfile, type SourceFile, type State } from './api'
import type { FieldRow, Issue, Plate, Result, Snapshot } from './domain'
import { EvidenceLinks, Grid, Heading, LoadingState, Modal, Notice, Panel, SourceView, Tabs, Tag, type OpenEvidence } from './ui'
import type { Page, StartJob, StartUpload } from './workspace'
import { ApprovalDialog, type Approval } from './approval'
import { References } from './guidance'

export interface Screens {
  profile: ResearchProfile; state: State<Snapshot>; files: SourceFile[]; open: OpenEvidence
  startJob: StartJob; upload: StartUpload; go: (page: Page) => void
}

const label = (value: string) => value[0]?.toUpperCase() + value.slice(1)
const whyItMatters: Record<string, string> = {
  'LAB-001': 'KIESIS needs the lab inventory to tell whether the reported total includes controls or additional plates.',
  'LAB-002': 'Control records help the researcher assess whether the lab results can be approved.',
  'LAB-003': 'The agreed counting rules affect which readings contribute to the reported bacterial load.',
  'MAN-001': 'Readers need the actual number of samples to understand the size and limits of the study.',
  'MAN-005': 'The morning and afternoon samples are linked by stall. The test should account for that link.',
  'CFU-002': 'This sample has no numerical estimate under the current rules. That can affect which stalls are included in the comparison.',
}

export function Findings({ items, open, inspect }: { items: Issue[]; open: OpenEvidence; inspect: (item: Issue) => void }) {
  return items.length ? <ul className="rows">{items.map(item => <li className="row" key={item.id}>
    <div><button className="btn text" onClick={() => inspect(item)}>{item.title}<ChevronRight size={14} /></button>
      <p>{item.actual}</p><EvidenceLinks items={item.evidence.slice(0, 1)} open={open} /></div>
    <Tag text={label(item.status === 'open' ? item.severity : item.status)} />
  </li>)}</ul> : <p className="muted">No matching findings.</p>
}

export function IssueDialog({ item, open, close, startJob, context }: {
  item: Issue; open: OpenEvidence; close: () => void; startJob: StartJob
  context?: { files: SourceFile[]; audit: string | null; upload: StartUpload }
}) {
  const [error, setError] = useState('')
  const [approval, setApproval] = useState<Approval | null>(null)
  const manuscript = item.id.startsWith('MAN-')
  if (approval && context) return <ApprovalDialog item={approval} audit={context.audit} files={context.files} startJob={startJob} close={close} />
  return <Modal title={item.title} onClose={close}>
    <div className="actions"><Tag text={label(item.severity)} /><Tag text={label(item.status)} /><code>{item.id}</code></div>
    <h3>What KIESIS found</h3><p>{item.actual}</p>
    {whyItMatters[item.rule] && <><h3>Why it matters</h3><p>{whyItMatters[item.rule]}</p></>}
    <h3>Your next step</h3><p>{item.action}</p>
    {item.evidence.length > 0 && <><h3>Where to check</h3><EvidenceLinks items={item.evidence} open={ref => { close(); open(ref) }} /></>}
    {error && <Notice tone="danger">{error}</Notice>}
    <p className="small muted">Related study objectives {item.objectives.join(', ')}</p>
    <div className="actions">
      {context && item.decision && <button className="btn primary" onClick={() => setApproval({
        kind: item.decision === 'controls' ? 'control' : 'scientific', target: item.decision === 'controls' ? '' : item.decision || '',
        title: item.decision === 'controls' ? 'Add verified control' : 'Record research decision', evidence: item.evidence,
      })}>Record your decision</button>}
      {context && manuscript && <button className="btn" onClick={() => setApproval({
        kind: 'revision', target: item.id, title: 'Draft manuscript revision', evidence: item.evidence,
      })}>Draft revision</button>}
      {context && <button className="btn" onClick={() => { close(); context.upload(manuscript ? 'manuscript' : 'laboratory evidence') }}>
        {manuscript ? 'Upload revised manuscript' : 'Upload evidence'}</button>}
      <button className="btn" onClick={async () => {
      try { startJob((await post<{ job: string }>('/issues/' + encodeURIComponent(item.id) + '/recheck')).job); close() }
      catch (failure) { setError((failure as Error).message) }
    }}><RotateCw size={15} /> Recheck</button></div>
  </Modal>
}

export function Overview({ profile, state, open, go, startJob, files, upload }: Screens) {
  const { scope, issues = [], historical, roadmap, statistics } = state.snapshot
  const [active, setActive] = useState<Issue | null>(null)
  const task = roadmap?.tasks.find(item => item.id === roadmap.next)
  const next = task?.issue
  const otherIssues = issues.filter(item => item.status !== 'resolved' && item.severity === 'critical' && item.id !== next?.id)
  const currentPhase = roadmap?.phases.find(phase => phase.number === task?.phase)
  const workbook = files.find(file => file.role === 'dataset' && file.active)
  const readiness = [
    { name: 'Laboratory review', status: statistics?.lab_approved ? 'Approved' : 'Needs review', approved: statistics?.lab_approved, page: 'Dataset' },
    { name: 'Analysis dataset', status: statistics?.data_approved ? 'Approved' : 'Awaiting approval', approved: statistics?.data_approved, page: 'Dataset' },
    { name: 'Statistical results', status: statistics?.status || 'Unavailable', approved: statistics?.status === 'Approved', page: 'Statistics' },
  ] as const
  return <>
    <div className="planning-heading">
      <Heading title="Research overview" />
      <button className="btn" onClick={() => go('Roadmap')}><MapIcon size={17} aria-hidden /> Open research roadmap <ArrowRight size={15} aria-hidden /></button>
    </div>
    <div className="overview-lead">
      <Panel className="next overview-next" tour="overview-task">
        <header className="overview-next-heading">
          <span className="planning-icon"><ClipboardCheck size={23} aria-hidden /></span>
          <div>
            <h2>{task?.title || (roadmap?.defense_ready ? 'Review your defense checklist' : 'Review your research tasks')}</h2>
            {currentPhase && <p className="small muted">{currentPhase.name}{state.stale && ' · Previous check'}</p>}
          </div>
        </header>
        <p>{next?.actual || task?.requirements || (roadmap?.defense_ready ? 'Your research tasks have been verified.' : 'Open the roadmap to see what is still needed.')}</p>
        {next?.id === 'LAB-001' && <p className="overview-next-hint">Check the lab log to see whether the reported total includes control plates.</p>}
        <div className="actions">
          <button className="btn primary" onClick={() => next ? setActive(next) : go('Roadmap')}>{task ? 'Continue task' : 'View roadmap'} <ArrowRight size={16} aria-hidden /></button>
          {next?.evidence[0] && <button className="btn" onClick={() => open(next.evidence[0])}>View evidence</button>}
        </div>
      </Panel>
      {roadmap && <Panel title="Research progress" className="stack overview-progress">
        <p className="overview-progress-count"><strong>{roadmap.verified}</strong> of {roadmap.total} tasks verified</p>
        <progress className="phase-progress" aria-label="Verified research tasks" value={roadmap.verified} max={roadmap.total || 1} />
        <div className="overview-defense">
          <GraduationCap size={19} aria-hidden />
          <div><strong>{roadmap.defense_ready ? 'Defense checklist complete' : 'Defense checklist open'}</strong>
            <p className="small muted">{roadmap.critical ? roadmap.critical + (roadmap.critical === 1 ? ' priority finding needs attention.' : ' priority findings need attention.')
              : roadmap.adviser_approval ? 'Adviser approval recorded.' : 'Adviser approval pending.'}</p></div>
        </div>
        <ul className="overview-readiness" aria-label="Research readiness">{readiness.map(({ name, status, approved, page }) =>
          <li key={name}><button className="btn text" onClick={() => go(page)}>{name}</button>
            <Tag text={state.stale ? 'Previous check' : status} tone={!state.stale && approved ? 'good' : 'warn'} /></li>)}</ul>
      </Panel>}
    </div>
    {scope && <Panel title="Study records" className="overview-records"><div className="metric-grid">
      {[[scope.stalls, 'Stalls'], [scope.samples.length, 'Meat samples'], [scope.pairs, 'Morning and afternoon pairs'],
        [Object.values(scope.plates).reduce((sum, value) => sum + value, 0), 'Recorded sample plates']].map(([value, name]) =>
        <div className="metric" key={name}><strong>{value}</strong><span>{name}</span></div>)}
    </div>
      {workbook && <div className="overview-source">
        <FileSpreadsheet size={18} aria-hidden />
        <div><span className="small muted">{state.stale ? 'Selected workbook' : 'Workbook used for analysis'}</span>
          <button className="btn text evidence-link" onClick={() => open({ file: workbook.id, locator: '' })}>{workbook.name} <ChevronRight size={15} aria-hidden /></button></div>
        <button className="btn" onClick={() => go('Dataset')}>Explore the dataset</button>
      </div>}
    </Panel>}
    {otherIssues.length > 0 && <Panel title="Other priority findings">
      <ul className="overview-findings">{otherIssues.slice(0, 3).map(item => <li key={item.id}>
        <button className="btn text" onClick={() => setActive(item)}>{item.title} <ChevronRight size={15} aria-hidden /></button>
      </li>)}</ul>
    </Panel>}
    <Panel className="overview-details">
      <details><summary>Research title and objectives</summary>
        <p>{profile.title}</p>
        <ol className="list-decimal pl-5 small stack">{profile.objectives.map(item => <li key={item}>{item}</li>)}</ol>
      </details>
      {historical && historical.report_count > 0 && <details><summary>Previous thesis review</summary>
        <p className="small muted">Reviewer’s earlier score {historical.score}/100</p>
        <EvidenceLinks items={historical.source_files.map(file => ({ file: file.id, locator: '', label: file.name }))} open={open} />
      </details>}
      <details><summary>Recent activity</summary>
        <ul className="rows">{state.activity.slice(0, 6).map(row => <li className="row" key={row.id}>
          <div>{row.action === 'Completed audit' ? 'Finished checking files' : row.action}{row.action !== 'Completed audit' && <p>{row.target}</p>}</div>
          <small>{new Date(row.created).toLocaleString()}</small></li>)}</ul>
      </details>
    </Panel>
    {active && <IssueDialog item={active} close={() => setActive(null)} open={open} startJob={startJob} context={{ files, audit: state.audit, upload }} />}
  </>
}

const DATA_TABS = ['Overview', 'Raw records', 'Laboratory QC', 'Plate inventory', 'CFU/g', 'Organoleptic', 'Sanitary', 'Environment', 'Analysis dataset'] as const
type DataTab = (typeof DATA_TABS)[number]
const DATA_ICONS = {
  Overview: LayoutGrid, 'Raw records': Table2, 'Laboratory QC': FlaskConical, 'Plate inventory': ListChecks, 'CFU/g': Calculator,
  Organoleptic: ClipboardCheck, Sanitary: ListChecks, Environment: Thermometer, 'Analysis dataset': Database,
}
const DATA_LABELS: Partial<Record<DataTab, string>> = { Organoleptic: 'Sensory scores', Sanitary: 'Stall hygiene', Environment: 'Field conditions' }
const PLATE_STATUS: Record<string, { label: string; detail?: string; tone: string }> = {
  Countable: { label: 'Within range', tone: 'good' },
  'Above range': { label: 'Above range', tone: 'warn' },
  'Below range': { label: 'Below range', tone: 'warn' },
  TNTC: { label: 'TNTC', detail: 'Too many to count', tone: 'info' },
  TFTC: { label: 'TFTC', detail: 'Too few to count reliably', tone: 'info' },
}

function DatasetMetrics({ items }: { items: { name: string; value: number | string }[] }) {
  return <dl className="dataset-metrics">{items.map(({ name, value }) => <div key={name}>
    <dt>{name}</dt><dd>{value}</dd>
  </div>)}</dl>
}

function PlateBreakdown({ plates, select }: { plates: Plate[]; select: (status: string) => void }) {
  const counts = new Map<string, number>()
  for (const plate of plates) counts.set(plate.classification, (counts.get(plate.classification) || 0) + 1)
  const entries = Array.from(new Set([...Object.keys(PLATE_STATUS), ...counts.keys()]))
    .flatMap(status => counts.has(status) ? [{ status, count: counts.get(status)! }] : [])
  return <Panel title="How the plate readings were classified" className="stack">
    {plates.length ? <>
      <div className="dataset-plate-bar" aria-hidden>{entries.map(({ status, count }) =>
        <span key={status} data-status={status} style={{ flexGrow: count }} />)}</div>
      <ul className="dataset-plate-legend">{entries.map(({ status, count }) => <li key={status}>
        <button type="button" className="dataset-legend-choice" onClick={() => select(status)}
          title={PLATE_STATUS[status]?.detail}>
          <i aria-hidden data-status={status} /><span>{PLATE_STATUS[status]?.label || status}</span><strong>{count}</strong>
        </button>
      </li>)}</ul>
      <p className="small muted">Select a category to see the original readings.</p>
    </> : <p className="small muted">Plate classifications appear after the workbook is checked.</p>}
  </Panel>
}

export function Dataset({ state, open, upload, files, startJob }: Screens) {
  const { plates = [], laboratory: lab, sheets = [], field, scope } = state.snapshot
  const [tab, setTab] = useState<DataTab>('Overview')
  const [filter, setFilter] = useState('')
  const [medium, setMedium] = useState('')
  const [status, setStatus] = useState('')
  const [limit, setLimit] = useState(60)
  const [sort, setSort] = useState('id')
  const [pane, setPane] = useState<Plate | Result | null>(null)
  const [approval, setApproval] = useState<Approval | null>(null)
  const [analysisLevel, setAnalysisLevel] = useState<'Samples' | 'Matched pairs'>('Samples')
  const navigation = useRef<HTMLElement>(null)
  const workbook = files.find(file => file.role === 'dataset' && file.active)
  const statistics = state.snapshot.statistics
  const matches = (value: string) => value.toLowerCase().includes(filter.trim().toLowerCase())
  const filtered = plates.filter(row => (!medium || row.medium === medium) && (!status || row.classification === status) &&
      matches([row.id, row.barangay, row.classification, row.period === 'AM' ? 'morning' : 'afternoon'].join(' ')))
    .sort((a, b) => sort === 'dilution' ? a.dilution - b.dilution : sort === 'status' ? a.classification.localeCompare(b.classification) : a.id.localeCompare(b.id))
  const results = lab?.results || []
  const filteredResults = results.filter(row => (!status || status === row.status) && matches(row.id))
  const fieldRows = field?.[tab === 'Organoleptic' ? 'sensory' : tab === 'Sanitary' ? 'sanitary' : 'environment'] || []
  const filteredField = fieldRows.filter(row => matches(['stall', row.stall, row.sample, row.period, row.item, row.parameter].join(' ')))
  const search = (name: string, placeholder?: string) => <label className="field dataset-search">{name}
    <input type="search" placeholder={placeholder} value={filter} onChange={event => { setFilter(event.target.value); setLimit(60) }} /></label>
  const statusFilter = (options: string[], labels: Record<string, { label: string }> = {}) =>
    <label className="field">Reading status<select value={status} onChange={event => { setStatus(event.target.value); setLimit(60) }}>
      <option value="">All statuses</option>
      {[...new Set(options)].map(option => <option key={option} value={option}>{labels[option]?.label || option}</option>)}
    </select></label>
  const changeView = (next: DataTab, nextStatus = '') => { setTab(next); setFilter(''); setStatus(nextStatus); setLimit(60) }
  function openView(next: DataTab, nextStatus = '') {
    changeView(next, nextStatus)
    requestAnimationFrame(() => navigation.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus())
  }
  const datasetConflicts = plates.filter(row => row.state === 'Conflict').length
  const sheetErrors = sheets.reduce((sum, sheet) => sum + sheet.errors, 0)
  const labApproved = !state.stale && statistics?.lab_approved
  return <>
    <div className="dataset-heading">
      <Heading title="Dataset">Trace each result from the recorded plate count to the values used in analysis.</Heading>
      <button type="button" className="btn" onClick={() => upload('dataset')}><Upload size={16} aria-hidden /> Add a workbook version</button>
    </div>
    <div className="dataset-workbench">
      <aside className="panel dataset-sidebar" ref={navigation}>
        <Tabs values={DATA_TABS} value={tab} tour="dataset-tabs" label="Dataset views" orientation="vertical"
          className="dataset-nav" onChange={next => changeView(next)} renderLabel={view => {
            const Icon = DATA_ICONS[view]
            return <><Icon size={17} aria-hidden /><span>{DATA_LABELS[view] || view}</span></>
          }} />
      </aside>
      <div className="dataset-output stack">
    {tab === 'Overview' && <>
      <Panel className="stack dataset-workbook">
        <div className="dataset-source-row">
          <span className="dataset-icon"><FileSpreadsheet size={23} aria-hidden /></span>
          <div><h2>{state.stale ? 'Selected workbook' : 'Workbook used for analysis'}</h2>
            {workbook ? <p className="workbook-name">{workbook.name}</p>
              : <p className="small muted">Choose a workbook under Workspace → Files or add a version here.</p>}</div>
          {workbook && <button className="btn primary" onClick={() => open({ file: workbook.id, locator: '' })}>Open workbook <ArrowRight size={15} aria-hidden /></button>}
        </div>
        <DatasetMetrics items={[
          { name: 'Meat samples', value: scope?.samples.length ?? '—' },
          { name: 'Matched stall pairs', value: scope?.pairs ?? '—' },
          { name: 'Recorded sample plates', value: plates.length },
          { name: 'Worksheets', value: sheets.length },
        ]} />
      </Panel>
      <div className="dataset-overview-grid">
        <PlateBreakdown plates={plates} select={next => { setMedium(''); openView('Raw records', next) }} />
        <Panel title="Laboratory review" className="stack">
          <Tag text={state.stale ? 'Previous check' : labApproved ? 'Laboratory approved' : lab ? 'Review needed' : 'Awaiting workbook'} tone={labApproved ? 'good' : 'warn'} />
          {lab && <><p className="small muted">{labApproved ? 'The current lab records have documented approval.'
            : 'Review the plate inventory, control records, and counting rules before approving the analysis dataset.'}</p>
            <div><button className="btn" onClick={() => openView('Plate inventory')}>Review plate inventory <ArrowRight size={15} aria-hidden /></button></div></>}
        </Panel>
      </div>
      <Panel title="Follow the data" className="stack">
        <ol className="dataset-flow" aria-label="From recorded plates to analysis">
          {([
            ['Raw records', 'Recorded readings'],
            ['CFU/g', 'Calculated bacterial loads'],
            ['Analysis dataset', 'Samples and matched pairs'],
          ] as const).map(([view, description], index, steps) => {
            const Icon = DATA_ICONS[view]
            return <li key={view}><button type="button" onClick={() => openView(view)}>
              <span className="dataset-icon"><Icon size={19} aria-hidden /></span>
              <span><strong>{view}</strong><small>{description}</small></span>
            </button>{index < steps.length - 1 && <ChevronRight size={15} aria-hidden className="dataset-flow-arrow" />}</li>
          })}
        </ol>
      </Panel>
      <Panel title="Workbook sheets" className="stack dataset-results">
        <p className="small muted">{datasetConflicts} plate {datasetConflicts === 1 ? 'disagreement' : 'disagreements'} between sheets · {sheetErrors} Excel {sheetErrors === 1 ? 'error' : 'errors'}</p>
        {sheets.length ? <div className="dataset-sheet-list">
          <div className="dataset-sheet-header" aria-hidden><span>Worksheet</span><span>Filled cells</span><span>Formulas</span><span>Excel errors</span></div>
          <ul aria-label="Workbook worksheets">{sheets.map(row => <li key={row.file + ':' + row.sheet}>
            <button className="btn text" onClick={() => open({ file: row.file, locator: 'sheet:' + row.sheet + '!' })}>{row.sheet} <ChevronRight size={14} aria-hidden /></button>
            <dl>
              <div><dt>Filled cells</dt><dd>{row.cells}</dd></div>
              <div><dt>Formulas</dt><dd>{row.formulas}</dd></div>
              <div><dt>Excel errors</dt><dd>{row.errors}</dd></div>
            </dl>
          </li>)}</ul>
        </div> : <p className="small muted">No worksheets were included in the last check.</p>}
      </Panel>
    </>}
    {tab === 'Raw records' && <Panel title="Recorded sample plates" className="stack dataset-results dataset-records">
      <p className="small muted">Each row is one plate. Select a plate ID to compare its recorded values and open the source cells.</p>
      <div className="dataset-filters">{search('Find plate', 'Plate ID or barangay')}
        <label className="field">Medium<select value={medium} onChange={event => { setMedium(event.target.value); setLimit(60) }}>
        <option value="">Both media</option><option>PCA</option><option>MCA</option></select></label>
        {statusFilter(plates.map(row => row.classification), PLATE_STATUS)}
        <label className="field">Sort by<select value={sort} onChange={event => setSort(event.target.value)}>
          <option value="id">Plate ID</option><option value="dilution">Dilution</option><option value="status">Countability</option></select></label></div>
      <div className="dataset-table-toolbar">
        <span className="small muted" role="status">{filtered.length} of {plates.length} plates match</span>
        {(filter || medium || status) && <button className="btn text" onClick={() => { setMedium(''); changeView('Raw records') }}>Clear filters</button>}
        <details className="small muted"><summary>Reading labels</summary><p>AM is morning. PM is afternoon. TNTC means too many to count. TFTC means too few to count reliably.</p></details>
      </div>
      <Grid columnControl columns={['Plate', 'Barangay', 'Count', 'Countability', 'Source']} rows={filtered.slice(0, limit).map(row => [
        <button className="btn text mono dataset-record-link" onClick={() => setPane(row)}>{row.id}</button>, display(row.barangay),
        <span className="mono">{display(row.count)}</span>,
        <Tag text={PLATE_STATUS[row.classification]?.label || row.classification} tone={PLATE_STATUS[row.classification]?.tone || 'warn'} />,
        <EvidenceLinks items={row.evidence.slice(0, 1)} open={open} />,
      ])} />
      {limit < filtered.length && <div className="actions"><span className="small muted">Showing {limit} of {filtered.length} matching plates</span>
        <button className="btn" onClick={() => setLimit(limit + 60)}>Show more plates</button></div>}
    </Panel>}
    {tab === 'Laboratory QC' && lab && <>
      <Panel title="Which plate counts can be used"><p className="small muted mb-3">The workbook and manuscript list different ranges for usable counts. Review both with the original lab records before approving the rules.</p>
        <Grid columns={['Counting rules', 'Within range', 'Outside range', 'Too many', 'Too few']} rows={Object.entries(lab.scenarios).map(([name, counts]) =>
        [name, counts.Countable || 0, (counts['Above range'] || 0) + (counts['Below range'] || 0), counts.TNTC || 0, counts.TFTC || 0])} /></Panel>
      <Panel title="Dilution readings to review"><p className="small muted mb-3">{lab.dilution_checks.filter(row => row.flag).length} of {lab.dilution_checks.length} comparisons showed counts falling by less than half from one dilution to the next. Check these readings against the lab log.</p>
        <Grid columns={['Result', 'First mean', 'Second mean', 'Evidence']} rows={lab.dilution_checks.filter(row => row.flag).map(row =>
          [row.id, display(row.first_mean), display(row.second_mean), <EvidenceLinks items={row.evidence.slice(0, 2)} open={open} />])} /></Panel>
      <Panel title="Replicate differences"><Grid columns={['Plate group', 'Recorded replicates', 'Evidence']} rows={lab.replicate_flags.map(row =>
        [row.id, row.counts.join(' / '), <EvidenceLinks items={row.evidence} open={open} />])} /></Panel>
      <Panel title="MCA higher than PCA"><Grid columns={['Sample', 'PCA CFU/g', 'MCA CFU/g', 'Evidence']} rows={lab.medium_flags.map(row =>
        [row.sample, display(row.PCA), display(row.MCA), <EvidenceLinks items={row.evidence.slice(0, 2)} open={open} />])} /></Panel>
    </>}
    {tab === 'Plate inventory' && lab && <>
      <Panel title="Sample plates and controls" className="stack">
        <DatasetMetrics items={[
          { name: 'Recorded sample plates', value: plates.length },
          { name: 'Reported total plates', value: display(lab.inventory.reported.total) },
          { name: 'Documented controls', value: lab.controls.length },
        ]} />
        <p className="small">The difference depends on whether the reported medium totals include the controls.</p>
        <Grid columns={['Category', 'Recorded', 'Reported']} rows={['PCA', 'MCA', 'controls', 'total'].map(key =>
          [label(key), lab.inventory.recorded[key], lab.inventory.reported[key]])} />
        <p className="small">If the reported medium totals count controls separately, {lab.inventory.conditional_gap} records need explaining. If those totals already include all controls, the difference is {lab.inventory.overlap_gap}.</p>
        {lab.inventory.reconciliation && <p className="small">Recorded reconciliation: {lab.inventory.reconciliation.note}</p>}
        <p className="small">The study reports {lab.inventory.reported_growth.toLowerCase()} on the control plates. KIESIS has documentation for {lab.controls.length} control plates.</p>
        <div><button className="btn" onClick={() => upload('laboratory evidence')}>Upload laboratory evidence</button></div>
      </Panel>
      <Panel title="Control register"><button className="btn mb-3" onClick={() => setApproval({ kind: 'control', target: '', title: 'Add verified control' })}>Add verified control</button>
        <Grid columns={['Control ID', 'Medium', 'Allocation', 'Date', 'Result', 'Evidence']} rows={lab.controls.map(row =>
        [row.id, row.medium, row.allocation, row.date, row.result, <EvidenceLinks items={row.evidence} open={open} />])} /></Panel>
    </>}
    {tab === 'CFU/g' && lab && <Panel title="Bacterial load calculations" className="stack dataset-results dataset-records">
      <p className="small muted">CFU/g means colony-forming units per gram. Select a result to see the original readings and the calculation.</p>
      {lab.criteria_status === 'Provisional' && <Notice tone="warn">These are preliminary estimates. Confirm the lab counting rules before using the results in the final thesis.</Notice>}
      <div className="dataset-filters">{search('Filter by result ID', 'Try S4/PM/MCA')}{statusFilter(results.map(row => row.status))}</div>
      <div className="dataset-table-toolbar"><span className="small muted" role="status">{filteredResults.length} of {results.length} results match</span>
        {(filter || status) && <button className="btn text" onClick={() => changeView('CFU/g')}>Clear filters</button>}</div>
      <Grid columns={['Result', 'Workbook CFU/g', 'Recomputed CFU/g', 'Difference', 'Log₁₀', 'Status']}
        rows={filteredResults.map(row => [
          <button className="btn text mono dataset-record-link" onClick={() => setPane(row)}>{row.id}</button>, display(row.recorded), display(row.value),
          display(row.difference), display(row.log), <Tag text={row.status} tone={row.status === 'Quantified' ? 'info' : 'warn'} />,
        ])} /></Panel>}
    {['Organoleptic', 'Sanitary', 'Environment'].includes(tab) && <Panel title={tab === 'Organoleptic' ? 'Sensory scores' : tab === 'Sanitary' ? 'Stall hygiene checklist' : 'Conditions at the stalls'} className="stack dataset-results">
      {tab === 'Organoleptic' && <p className="small muted">The five scores describe muscle color, fat color, fiber, consistency, and odor.</p>}
      {tab === 'Sanitary' && <p className="small muted">Each stall has one eight-item checklist covering handling, display, and cleanliness.</p>}
      {tab === 'Environment' && <p className="small muted">The workbook groups observations by morning and afternoon. Exact collection times need field records.</p>}
      <div className="dataset-filters">{search('Filter observations', 'Search by stall or detail')}</div>
      <span className="small muted" role="status">{filteredField.length} of {fieldRows.length} observations match</span>
      <FieldGrid kind={tab} rows={filteredField.slice(0, limit)} open={open} />
      {filteredField.length > limit && <div><button className="btn" onClick={() => setLimit(limit + 60)}>Show more observations</button></div>}
    </Panel>}
    {tab === 'Analysis dataset' && scope && <Panel title="Analysis dataset" className="stack dataset-results">
      <p className="small muted">Samples shows one meat sample per row. Matched pairs groups the morning and afternoon estimates by stall.</p>
      <Tabs values={['Samples', 'Matched pairs']} value={analysisLevel} onChange={setAnalysisLevel} />
      {analysisLevel === 'Samples' ? <Grid columns={['Sample', 'Stall', 'Period', 'Barangay', 'TPC CFU/g', 'MCA CFU/g', 'Sensory total', 'Evidence']}
        rows={(state.snapshot.statistics?.samples || []).map(row => [row.id, row.stall, row.period, row.barangay, display(row.PCA.value),
          display(row.MCA.value), display(row.sensory?.total), <EvidenceLinks items={row.evidence} open={open} />])} />
        : <Grid columns={['Stall', 'Sanitary score', 'TPC paired difference', 'MCA paired difference', 'Exclusions']}
          rows={(state.snapshot.statistics?.pairs || []).map(row => [row.stall, display(row.sanitary), display(row.differences.PCA), display(row.differences.MCA),
            Object.entries(row.exclusion).filter(([, reason]) => reason).map(([medium, reason]) => medium + ' ' + reason).join(' · ') || '—'])} />}
      {state.snapshot.statistics?.lab_approved && <div><button className="btn" onClick={() => setApproval({ kind: 'dataset', target: 'analysis', title: 'Approve analysis dataset' })}>Approve dataset</button></div>}
    </Panel>}
    {((!lab && ['Laboratory QC', 'Plate inventory', 'CFU/g'].includes(tab)) || (!scope && tab === 'Analysis dataset')) &&
      <Panel><p className="small muted">This view is available after KIESIS checks a workbook.</p></Panel>}
      </div>
    </div>
    {pane && <Modal title={pane.id} onClose={() => setPane(null)} className="dataset-inspector">
      {'observations' in pane ? <>
        <div className="actions"><Tag text={pane.state} /><Tag text={pane.classification} tone={PLATE_STATUS[pane.classification]?.tone} /></div>
        <DatasetMetrics items={[
          { name: 'Stall', value: pane.stall },
          { name: 'Selling period', value: pane.period === 'AM' ? 'Morning' : pane.period === 'PM' ? 'Afternoon' : pane.period },
          { name: 'Count used by KIESIS', value: display(pane.count) },
        ]} />
        <h3>Values in the workbook</h3>
        <Grid columns={['Original value', 'Evidence']} rows={pane.observations.map(row => [display(row.original),
          <EvidenceLinks items={row.source ? [row.source] : []} open={ref => { setPane(null); open(ref) }} />])} />
        <div><button className="btn primary" onClick={() => { setApproval({ kind: 'plate_correction', target: pane.id, title: 'Review plate correction' }); setPane(null) }}>Record evidence-backed correction</button></div>
      </> : <>
        <Tag text={pane.status} tone={pane.status === 'Quantified' ? 'info' : 'warn'} />
        <DatasetMetrics items={[
          { name: 'Workbook CFU/g', value: display(pane.recorded) },
          { name: 'Recomputed CFU/g', value: display(pane.value) },
          { name: 'Log₁₀ CFU/g', value: display(pane.log) },
        ]} />
        {pane.value === null && <p className="small muted">KIESIS has no numerical estimate for this sample under the current counting rules.</p>}
        <details className="dataset-calculation">
          <summary>Calculation details</summary>
          <p>Selected dilutions {pane.selection.map(display).join(', ') || '—'} · Counting range {pane.criteria.join('–')}</p>
          {pane.value !== null && <p className="mono">ΣC {display(pane.sum)} ÷ {display(pane.denominator)} = {display(pane.value)} CFU/g</p>}
          <p>Selected plates {pane.selected_plates.join(', ') || '—'}</p>
        </details>
        <h3>Workbook evidence</h3>
        <EvidenceLinks items={[...pane.evidence, ...pane.workbook_evidence]} open={ref => { setPane(null); open(ref) }} />
      </>}
    </Modal>}
    {approval && <ApprovalDialog item={approval} audit={state.audit} files={files} startJob={startJob} close={() => setApproval(null)} />}
  </>
}

function FieldGrid({ kind, rows, open }: { kind: string; rows: FieldRow[]; open: OpenEvidence }) {
  if (kind === 'Sanitary') {
    const groups = new Map<number, FieldRow[]>()
    for (const row of rows) groups.set(row.stall, [...(groups.get(row.stall) || []), row])
    const stalls = Array.from(groups.entries()).sort(([first], [second]) => first - second)
    return <div className="stall-checklist-groups">
      {stalls.map(([stall, observations], index) => {
        const yes = observations.filter(row => row.score === 1).length
        const no = observations.filter(row => row.score === 0).length
        const unknown = observations.length - yes - no
        const title = 'Stall ' + stall
        return <section className="stall-checklist-group" data-stall={stall}
          aria-labelledby={'sanitary-stall-' + index} key={stall}>
          <header className="stall-checklist-head">
            <div><h3 id={'sanitary-stall-' + index}>{title}</h3>
              <span className="small muted">{observations.length} checklist items</span></div>
            <span className="small muted">{yes} yes · {no} no · {unknown} unknown</span>
          </header>
          <Grid columns={['Checklist item', 'Compliance', 'Evidence']} rows={observations.map(row => [
            row.item, row.score === 1 ? 'Yes' : row.score === 0 ? 'No' : 'Unknown',
            <EvidenceLinks items={row.evidence.slice(0, 1)} open={open} />,
          ])} />
        </section>
      })}
    </div>
  }
  const columns = kind === 'Organoleptic' ? ['Sample', 'Scores', 'Total', 'Category', 'Evidence']
    : ['Stall', 'Period', 'Workbook date', 'Parameter', 'Recorded', 'Normalized', 'Evidence']
  return <Grid columns={columns} rows={rows.map(row => {
    const cells = kind === 'Organoleptic' ? [row.sample, row.scores?.join(', '), display(row.total), display(row.category)]
      : [row.stall, row.period, display(row.date), row.parameter, display(row.original), display(row.value)]
    return [...cells, <EvidenceLinks items={row.evidence.slice(0, 1)} open={open} />]
  })} />
}

const MANUSCRIPT_TABS = ['Document', 'Annotations', 'Findings', 'Alignment', 'References', 'Version history'] as const
const NO_PASSAGE_ANNOTATIONS: PassageAnnotation[] = []

interface ManuscriptAnnotation {
  issue: Issue
  evidence: Evidence
  passage: Passage
  detail?: { title: string; reason: string; action: string }
}

type CitationReview = NonNullable<Snapshot['literature']>['citations'][number]

function citationReview(citation: CitationReview) {
  if (citation.status === 'Reference not matched') return {
    title: citation.text + ' · no matching reference',
    reason: 'KIESIS could not match this in-text citation to an author-and-year entry in the bibliography.',
    action: 'Check the original publication. Add its verified full reference, or correct the citation if the source details differ.',
  }
  if (citation.status === 'Year discrepancy') return {
    title: citation.text + ' · year differs',
    reason: 'A bibliography entry for this author was found, but not for the cited year.',
    action: 'Check the publication year in the original source, then correct the in-text year or bibliography entry.',
  }
  if (citation.status === 'Ambiguous') return {
    title: citation.text + ' · multiple matches',
    reason: 'More than one bibliography entry matches this author and year.',
    action: 'Check which publication supports this sentence and disambiguate its in-text citation and reference entry.',
  }
  if (citation.status === 'Author spelling needs review') return {
    title: citation.text + ' · author spelling',
    reason: 'The in-text coauthor name does not match the extracted bibliography author names.',
    action: 'Compare the author names with the original publication and correct the in-text citation or reference entry.',
  }
  return {
    title: citation.text + ' · ' + citation.status,
    reason: 'This citation needs a manual source check.',
    action: 'Compare the in-text citation and bibliography entry with the original publication, then correct the mismatch.',
  }
}

function manuscriptAnnotations(source: ExtractedSource, issues: Issue[], citations: CitationReview[]): ManuscriptAnnotation[] {
  const passages = new Map((source.extraction?.passages || []).map(passage => [passage.id, passage]))
  const order = new Map((source.extraction?.passages || []).map((passage, index) => [passage.id, index]))
  return issues.filter(item => item.status !== 'resolved').flatMap(issue =>
    issue.evidence.flatMap(evidence => {
      const passage = evidence.file === source.id ? passages.get(evidence.locator) : undefined
      if (!passage?.text) return []
      if (issue.rule !== 'MAN-017') return [{ issue, evidence, passage }]
      const needsReview = citations.filter(citation => citation.status !== 'Matched' &&
        citation.evidence.some(reference => reference.file === source.id && reference.locator === evidence.locator))
      return needsReview.length
        ? needsReview.map(citation => ({ issue, evidence, passage, detail: citationReview(citation) }))
        : [{ issue, evidence, passage }]
    })).sort((left, right) => (order.get(left.passage.id) ?? 0) - (order.get(right.passage.id) ?? 0))
}

export function buildPreviewAnnotations(source: ExtractedSource, snapshot?: Snapshot): PassageAnnotation[] {
  if (!snapshot) return []
  const issues = (snapshot.issues || []).filter(item => item.id.startsWith('MAN-'))
  const citations = snapshot.literature?.citations || []
  return manuscriptAnnotations(source, issues, citations).map(({ issue, evidence, passage, detail }) => ({
    locator: evidence.locator, text: passage.text, section: passage.section, rows: passage.rows,
    title: detail?.title || issue.title,
    severity: issue.severity,
    reason: detail?.reason || issue.actual,
    action: detail?.action || issue.action,
  }))
}

function ManuscriptMarkup({ issues, annotations, stale, scan, open, inspect }: {
  issues: Issue[]
  annotations: ManuscriptAnnotation[]
  stale: boolean
  scan?: { id: string; name: string }
  open: OpenEvidence
  inspect: (item: Issue) => void
}) {
  const markedIssues = new Set(annotations.map(annotation => annotation.issue.id))
  const unlocated = issues.filter(item => item.status !== 'resolved' && !markedIssues.has(item.id))
  return <Panel title="Annotations" className="stack">
    <div className="actions">
      <Tag text={annotations.length + ' highlighted passage' + (annotations.length === 1 ? '' : 's')} />
      {scan && <button className="btn" onClick={() => open({ file: scan.id, locator: '' })}>Open historical alignment scan</button>}
    </div>
    <p className="small muted">Each box links an unchanged manuscript passage to a KIESIS finding and a next step.</p>
    {stale && <Notice tone="warn">The audit is out of date. Wait for the current files to finish checking before relying on these annotations.</Notice>}
    {annotations.length ? <div className="manuscript-annotations">{annotations.map(({ issue, evidence, passage, detail }, index) =>
      <article className="manuscript-annotation" data-severity={issue.severity} key={issue.id + evidence.locator + detail?.title + index}>
        <div className="manuscript-annotation-head">
          <Tag text={label(issue.severity)} />
          <span className="passage-locator">{passage.page ? 'Page ' + passage.page
            : passage.section + ' · ' + (passage.id.startsWith('p:') ? 'Paragraph ' + passage.id.slice(2) : passage.id)}</span>
        </div>
        <h3>{detail?.title || issue.title}</h3>
        {passage.kind === 'page' ? <div className="manuscript-page-note">
          <p className="small muted">Page-level match only; precise paragraph coordinates are unavailable in this PDF.</p>
          <p>{passage.text.slice(0, 620)}{passage.text.length > 620 ? '…' : ''}</p>
        </div> : <blockquote className="manuscript-quoted-passage"><mark>{passage.text}</mark></blockquote>}
        <p className="small"><strong>Next step:</strong> {detail?.action || issue.action}</p>
        <details className="small">
          <summary>Why was this flagged?</summary>
          <p className="mt-2">{detail?.reason || issue.actual}</p>
          {detail && <p className="muted">{issue.actual}</p>}
          {issue.objectives.length > 0 && <p className="muted">Related objectives: {issue.objectives.join(', ')}</p>}
        </details>
        <div className="actions">
          <EvidenceLinks items={[evidence]} open={open} />
          <button className="btn text" onClick={() => inspect(issue)}>Finding details</button>
        </div>
      </article>)}</div> : <p className="muted">No current unresolved findings are linked to an exact passage in this manuscript.</p>}
    {unlocated.length > 0 && <details className="small">
      <summary>{unlocated.length} other finding{unlocated.length === 1 ? '' : 's'} without a precise passage highlight</summary>
      <p className="muted">These may rely on workbook evidence or require manual confirmation.</p>
      <Findings items={unlocated} open={open} inspect={inspect} />
    </details>}
    <details className="small">
      <summary>About the previous alignment scan</summary>
      <div className="stack mt-2">
        <p>The scan is a historical reviewer-created diagnostic. Its 57/100 score is a heuristic, not an institutional grade or current approval. KIESIS links highlights only where a current finding maps to an active-manuscript passage.</p>
        <p className="muted">Literature support, research-gap quality, permissions, sample-size rationale, actual lab records, and scientific or adviser approval still need human or primary-record review. Automated text checks cannot confirm that an unrecorded procedure occurred.</p>
      </div>
    </details>
  </Panel>
}

export function Manuscript({ state, files, profile, open, startJob, upload }: Screens) {
  const [tab, setTab] = useState<(typeof MANUSCRIPT_TABS)[number]>('Document')
  const [showMarkup, setShowMarkup] = useState(true)
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<Issue | null>(null)
  const [approval, setApproval] = useState<Approval | null>(null)
  const [previous, setPrevious] = useState('')
  const current = state.snapshot.manuscript
  useEffect(() => setShowMarkup(true), [current])
  const source = useQuery({ queryKey: ['file', current], queryFn: () => api<ExtractedSource>('/files/' + current), enabled: !!current })
  const issues = useMemo(() => (state.snapshot.issues || []).filter(item => item.id.startsWith('MAN-')), [state.snapshot.issues])
  const citations = state.snapshot.literature?.citations
  const annotations = useMemo(() => source.data ? manuscriptAnnotations(source.data, issues, citations || []) : [],
    [source.data, issues, citations])
  const previewAnnotations = useMemo<PassageAnnotation[]>(() => annotations.map(({ issue, evidence, passage, detail }) => ({
    locator: evidence.locator, text: passage.text, section: passage.section, rows: passage.rows,
    title: detail?.title || issue.title,
    severity: issue.severity, reason: detail?.reason || issue.actual, action: detail?.action || issue.action,
  })), [annotations])
  const canToggleMarkup = /\.docx$/i.test(source.data?.name || '')
  const scan = state.snapshot.historical?.source_files.find(file => /\.pdf$/i.test(file.name) && /alignment/i.test(file.name))
  const diff = useQuery({ queryKey: ['diff', previous, current], enabled: !!previous && !!current && tab === 'Version history',
    queryFn: () => api<{ kind: string; before: { file: string; id: string; text: string }[]; after: { file: string; id: string; text: string }[] }[]>(
      '/manuscript/compare?before=' + previous + '&after=' + current) })
  return <>
    <div className="planning-heading">
      <Heading title="Manuscript">Review the current draft and trace each finding to its original passage.</Heading>
      <button className="btn" onClick={() => upload('manuscript')}><FileText size={16} /> Upload revision</button>
    </div>
    <Tabs values={MANUSCRIPT_TABS} value={tab} onChange={setTab} tour="manuscript-tabs" />
    {tab === 'Document' && <Panel title={source.data?.name || 'Current document'}>
      {source.data ? <div className="stack">
        <div className="actions">
          <button className="btn" onClick={() => setTab('Annotations')}>View annotations</button>
          {canToggleMarkup && previewAnnotations.length > 0 && <button className="btn" aria-pressed={showMarkup}
            aria-label={showMarkup ? 'View original document without annotations' : 'Show annotations on document'}
            onClick={() => setShowMarkup(value => !value)}>
            {showMarkup ? <EyeOff size={15} /> : <Eye size={15} />}
            {showMarkup ? 'View original' : 'Show annotations'}
          </button>}
        </div>
        <SourceView key={source.data.id} source={source.data}
          annotations={canToggleMarkup && !showMarkup ? NO_PASSAGE_ANNOTATIONS : previewAnnotations} />
      </div>
        : current && source.isPending ? <LoadingState label="Opening manuscript…" />
          : source.isError ? <Notice tone="danger">{source.error.message}</Notice>
            : <p className="muted">Import a manuscript to inspect its passages.</p>}
    </Panel>}
    {tab === 'Annotations' && (source.data
      ? <ManuscriptMarkup issues={issues} annotations={annotations} stale={state.stale} scan={scan} open={open} inspect={setSelected} />
      : current && source.isPending ? <LoadingState label="Opening manuscript passages…" />
        : source.isError ? <Notice tone="danger">{source.error.message}</Notice>
          : <p className="muted">Import a manuscript to create passage annotations.</p>)}
    {tab === 'Findings' && <Panel title="Manuscript findings" className="stack">
      <label className="field">Filter findings<input type="search" value={filter} onChange={event => setFilter(event.target.value)} /></label>
      <Findings items={issues.filter(item => (item.title + item.id + item.status).toLowerCase().includes(filter.toLowerCase()))} open={open} inspect={setSelected} />
    </Panel>}
    {tab === 'Findings' && state.snapshot.semantic && <Panel title="Semantic review" className="stack">
      <Tag text={state.snapshot.semantic.status} />
      {state.snapshot.semantic.answer && <p>{state.snapshot.semantic.answer}</p>}
      {state.snapshot.semantic.proposals.map((text, index) => <p className="small" key={index}>{text}</p>)}
      <EvidenceLinks items={state.snapshot.semantic.sources} open={open} />
    </Panel>}
    {tab === 'Alignment' && <Panel title="Research objective alignment"><Grid columns={['Objective', 'Variables', 'Instrument', 'Data', 'Method', 'Results', 'Discussion', 'Conclusion', 'Status', 'Evidence']}
      rows={(state.snapshot.alignment || []).map(item => [item.title, item.variables, item.instrument, item.data, item.method, item.results, item.discussion,
        item.conclusion, <Tag text={item.status} />, <EvidenceLinks items={item.evidence} open={open} />])} /></Panel>}
    {tab === 'References' && <Panel title="Literature and references"><References data={state.snapshot.literature} open={open} review={setApproval} /></Panel>}
    {tab === 'Version history' && <Panel title="Manuscript versions"><ul className="rows">{files.filter(file => file.role === 'manuscript').map(file =>
      <li key={file.id} className="row"><div>{file.name}<p>{new Date(file.created).toLocaleString()}</p></div>
        <Tag text={file.active ? 'Current' : 'Archived'} /><div className="actions">
          <button className="btn" onClick={() => open({ file: file.id, locator: '' })}>Open version</button>
          {current && file.id !== current && file.extracted && <button className="btn" onClick={() => setPrevious(file.id)}>Compare with current</button>}</div></li>)}</ul>
      {diff.isError && <Notice tone="danger">{diff.error.message}</Notice>}
      {previous && current && diff.isPending && <LoadingState label="Comparing manuscript versions…" compact />}
      {diff.data && <Grid columns={['Change', 'Previous version', 'Current version']} rows={diff.data.slice(0, 60).map(row => [
        row.kind, <EvidenceLinks items={row.before.slice(0, 4).map(item => ({ file: item.file, locator: item.id, label: item.text.slice(0, 110) }))} open={open} />,
        <EvidenceLinks items={row.after.slice(0, 4).map(item => ({ file: item.file, locator: item.id, label: item.text.slice(0, 110) }))} open={open} />,
      ])} />}</Panel>}
    {selected && <IssueDialog item={selected} close={() => setSelected(null)} open={open} startJob={startJob} context={{ files, audit: state.audit, upload }} />}
    {approval && <ApprovalDialog item={approval} audit={state.audit} files={files} startJob={startJob} close={() => setApproval(null)} />}
  </>
}
