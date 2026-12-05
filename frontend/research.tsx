import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ChevronRight, FileText, RotateCw } from 'lucide-react'
import { api, display, post, type ExtractedSource, type ResearchProfile, type SourceFile, type State } from './api'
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
  const { scope, issues = [], historical } = state.snapshot
  const roadmap = state.snapshot.roadmap
  const [active, setActive] = useState<Issue | null>(null)
  const critical = issues.filter(item => item.status !== 'resolved' && item.severity === 'critical')
  const task = roadmap?.tasks.find(item => item.id === roadmap.next)
  const next = task?.issue
  const workbook = files.find(file => file.role === 'dataset' && file.active)
  return <>
    <Heading title="Research overview">{profile.title}</Heading>
    <Panel className="next" tour="overview-task"><span className="eyebrow">Your next step</span>
      <h2>{task?.title || 'Review your research progress'}</h2>
      <p>{next?.actual || task?.requirements || 'Review available evidence and requirements on the roadmap.'}</p>
      {next?.id === 'LAB-001' && <p className="small">Check the lab log to see whether the reported total includes control plates.</p>}
      <div className="actions"><button className="btn primary" onClick={() => next ? setActive(next) : go('Roadmap')}>Continue task <ArrowRight size={16} /></button>
        {next?.evidence[0] && <button className="btn" onClick={() => open(next.evidence[0])}>View evidence</button>}</div>
    </Panel>
    {scope && <Panel title="What the workbook records"><div className="metric-grid">
      {[[scope.stalls, 'Stalls'], [scope.samples.length, 'Meat samples'], [scope.pairs, 'Morning and afternoon pairs'],
        [Object.values(scope.plates).reduce((sum, value) => sum + value, 0), 'Recorded sample plates']].map(([value, name]) =>
        <div className="metric" key={name}><strong>{value}</strong><span>{name}</span></div>)}
    </div>
      {workbook && <div className="source-current"><span className="small muted">Workbook used for analysis</span>
        <button className="btn text evidence-link" onClick={() => open({ file: workbook.id, locator: '' })}>{workbook.name} <ChevronRight size={15} /></button></div>}
    </Panel>}
    {roadmap && <Panel title="Research progress"><div className="actions">
      <Tag text={roadmap.blocked + ' waiting'} />
      <Tag text={roadmap.critical + ' priority issues'} tone={roadmap.critical ? 'warn' : 'good'} /></div>
      <progress className="phase-progress" aria-label="Research progress" value={roadmap.verified} max={roadmap.total || 1} />
      <p className="small">{roadmap.verified} of {roadmap.total} tasks verified. {roadmap.defense_ready ? 'The defense checklist is complete.' : 'The defense checklist is still open.'}</p>
    </Panel>}
    <div className="two-col"><Panel title="Issues to resolve first">
      <Findings items={critical.slice(0, 3)} open={open} inspect={setActive} />
      {critical.length > 3 && <button className="btn text" onClick={() => go('Roadmap')}>See all research tasks <ArrowRight size={15} /></button>}
    </Panel>
      <div className="stack"><Panel title="Research objectives"><ol className="list-decimal pl-5 small stack">
        {profile.objectives.map(item => <li key={item}>{item}</li>)}</ol></Panel>
        {historical && historical.report_count > 0 && <Panel title="Previous thesis review"><div className="actions"><Tag text="Reviewer’s earlier score" /><strong>{historical.score}/100</strong></div>
          <EvidenceLinks items={historical.source_files.map(file => ({ file: file.id, locator: '', label: file.name }))} open={open} /></Panel>}</div>
    </div>
    <Panel title="Recent activity"><ul className="rows">{state.activity.slice(0, 6).map(row => <li className="row" key={row.id}>
      <div>{row.action === 'Completed audit' ? 'Finished checking files' : row.action}{row.action !== 'Completed audit' && <p>{row.target}</p>}</div>
      <small>{new Date(row.created).toLocaleString()}</small></li>)}</ul></Panel>
    {active && <IssueDialog item={active} close={() => setActive(null)} open={open} startJob={startJob} context={{ files, audit: state.audit, upload }} />}
  </>
}

const DATA_TABS = ['Overview', 'Raw records', 'Laboratory QC', 'Plate inventory', 'CFU/g', 'Organoleptic', 'Sanitary', 'Environment', 'Analysis dataset'] as const

export function Dataset({ state, open, upload, files, startJob }: Screens) {
  const { plates = [], laboratory: lab, sheets = [], field, scope } = state.snapshot
  const [tab, setTab] = useState<(typeof DATA_TABS)[number]>('Overview')
  const [filter, setFilter] = useState('')
  const [medium, setMedium] = useState('')
  const [limit, setLimit] = useState(60)
  const [sort, setSort] = useState('id')
  const [pane, setPane] = useState<Plate | Result | null>(null)
  const [approval, setApproval] = useState<Approval | null>(null)
  const [analysisLevel, setAnalysisLevel] = useState<'Samples' | 'Matched pairs'>('Samples')
  const workbook = files.find(file => file.role === 'dataset' && file.active)
  const matches = (value: string) => value.toLowerCase().includes(filter.toLowerCase())
  const filtered = plates.filter(row => (!medium || row.medium === medium) && matches(row.id + ' ' + row.barangay + ' ' + row.classification))
    .sort((a, b) => sort === 'dilution' ? a.dilution - b.dilution : sort === 'status' ? a.classification.localeCompare(b.classification) : a.id.localeCompare(b.id))
  const fieldRows = field?.[tab === 'Organoleptic' ? 'sensory' : tab === 'Sanitary' ? 'sanitary' : 'environment'] || []
  const search = (name: string) => <label className="field">{name}<input type="search" value={filter} onChange={event => { setFilter(event.target.value); setLimit(60) }} /></label>
  return <>
    <Heading title="Dataset">See what was recorded, how bacterial loads were calculated, and which values need review.</Heading>
    <Tabs values={DATA_TABS} value={tab} tour="dataset-tabs" onChange={next => { setTab(next); setFilter(''); setLimit(60) }} />
    {tab === 'Overview' && <Panel title="Workbook used for analysis" className="stack">
      {workbook ? <div className="actions">
        <strong className="workbook-name">{workbook.name}</strong>
        <button className="btn" onClick={() => open({ file: workbook.id, locator: '' })}>Open workbook</button>
      </div> : <p className="muted">Choose a workbook under Workspace → Files or upload one here.</p>}
      <div><button className="btn" onClick={() => upload('dataset')}>Add a workbook version</button></div>
      <div className="actions">
        <Tag text={plates.length + ' unique sample plates'} />
        <Tag text={plates.filter(row => row.state === 'Conflict').length + ' disagreements between sheets'} />
      </div>
      <Grid columns={['Worksheet', 'Filled cells', 'Formulas', 'Excel errors']} rows={sheets.map(row => [
        <button className="btn text" onClick={() => open({ file: row.file, locator: 'sheet:' + row.sheet + '!' })}>{row.sheet}</button>,
        row.cells, row.formulas, row.errors,
      ])} /></Panel>}
    {tab === 'Raw records' && <Panel title="Recorded sample plates" className="stack">
      <p className="small muted">Each row is one lab plate. AM means morning and PM means afternoon. TNTC means too many colonies to count. TFTC means too few to count reliably.</p>
      <div className="actions">{search('Find plate')}<label className="field">Medium<select value={medium} onChange={event => setMedium(event.target.value)}>
        <option value="">Both</option><option>PCA</option><option>MCA</option></select></label>
        <label className="field">Sort by<select value={sort} onChange={event => setSort(event.target.value)}>
          <option value="id">Plate ID</option><option value="dilution">Dilution</option><option value="status">Countability</option></select></label></div>
      <Grid columnControl columns={['Plate', 'Barangay', 'Count', 'Countability', 'Source']} rows={filtered.slice(0, limit).map(row => [
        <button className="btn text mono" onClick={() => setPane(row)}>{row.id}</button>, display(row.barangay), display(row.count), row.classification,
        <EvidenceLinks items={row.evidence.slice(0, 1)} open={open} />,
      ])} />
      <div className="actions"><span className="small muted">{Math.min(limit, filtered.length)} of {filtered.length} records</span>
        {limit < filtered.length && <button className="btn" onClick={() => setLimit(limit + 60)}>Show more plates</button>}</div>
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
    {tab === 'CFU/g' && lab && <Panel title="Bacterial load calculations" className="stack">
      <p className="small muted">CFU/g means colony-forming units per gram. Select a result to see the original readings and the calculation.</p>
      {lab.criteria_status === 'Provisional' && <Notice tone="warn">These are preliminary estimates. Confirm the lab counting rules before using the results in the final thesis.</Notice>}
      {search('Filter by result ID')}<Grid columns={['Result', 'Workbook CFU/g', 'Recomputed CFU/g', 'Difference', 'Log₁₀', 'Status']}
        rows={lab.results.filter(row => matches(row.id)).map(row => [
          <button className="btn text mono" onClick={() => setPane(row)}>{row.id}</button>, display(row.recorded), display(row.value),
          display(row.difference), display(row.log), row.status,
        ])} /></Panel>}
    {['Organoleptic', 'Sanitary', 'Environment'].includes(tab) && <Panel title={tab === 'Organoleptic' ? 'Sensory scores' : tab === 'Sanitary' ? 'Stall hygiene checklist' : 'Conditions at the stalls'} className="stack">
      {tab === 'Organoleptic' && <p className="small muted">The five scores describe muscle color, fat color, fiber, consistency, and odor.</p>}
      {tab === 'Sanitary' && <p className="small muted">Each stall has one eight-item checklist covering handling, display, and cleanliness.</p>}
      {tab === 'Environment' && <p className="small muted">The workbook groups observations by morning and afternoon. Exact collection times need field records.</p>}
      {search('Filter observations')}<FieldGrid kind={tab} rows={fieldRows.filter(row => matches('stall ' + row.stall + ' ' + (row.period || '') + ' ' + (row.item || row.parameter || ''))).slice(0, limit)} open={open} />
      {fieldRows.length > limit && <button className="btn" onClick={() => setLimit(limit + 60)}>Show more observations</button>}
    </Panel>}
    {tab === 'Analysis dataset' && scope && <Panel title="Analysis dataset" className="stack">
      <Tabs values={['Samples', 'Matched pairs']} value={analysisLevel} onChange={setAnalysisLevel} />
      {analysisLevel === 'Samples' ? <Grid columns={['Sample', 'Stall', 'Period', 'Barangay', 'TPC CFU/g', 'MCA CFU/g', 'Sensory total', 'Evidence']}
        rows={(state.snapshot.statistics?.samples || []).map(row => [row.id, row.stall, row.period, row.barangay, display(row.PCA.value),
          display(row.MCA.value), display(row.sensory?.total), <EvidenceLinks items={row.evidence} open={open} />])} />
        : <Grid columns={['Stall', 'Sanitary score', 'TPC paired difference', 'MCA paired difference', 'Exclusions']}
          rows={(state.snapshot.statistics?.pairs || []).map(row => [row.stall, display(row.sanitary), display(row.differences.PCA), display(row.differences.MCA),
            Object.entries(row.exclusion).filter(([, reason]) => reason).map(([medium, reason]) => medium + ' ' + reason).join(' · ') || '—'])} />}
      {state.snapshot.statistics?.lab_approved && <div><button className="btn" onClick={() => setApproval({ kind: 'dataset', target: 'analysis', title: 'Approve analysis dataset' })}>Approve dataset</button></div>}
    </Panel>}
    {pane && <Modal title={pane.id} onClose={() => setPane(null)}>
      {'observations' in pane ? <>
        <p>{pane.state} · {pane.classification} · {display(pane.count)}</p>
        <Grid columns={['Original value', 'Evidence']} rows={pane.observations.map(row => [display(row.original),
          <EvidenceLinks items={row.source ? [row.source] : []} open={ref => { setPane(null); open(ref) }} />])} />
        <div><button className="btn primary" onClick={() => { setApproval({ kind: 'plate_correction', target: pane.id, title: 'Review plate correction' }); setPane(null) }}>Record evidence-backed correction</button></div>
      </> : <><Tag text={pane.status} /><p>Selected dilutions {pane.selection.map(display).join(', ')} · Criteria {pane.criteria.join('–')}</p>
        <p className="mono">ΣC {display(pane.sum)} / denominator {display(pane.denominator)} = {display(pane.value)} CFU/g</p>
        <p className="small">Selected plates {pane.selected_plates.join(', ') || '—'}</p>
        <EvidenceLinks items={[...pane.evidence, ...pane.workbook_evidence]} open={ref => { setPane(null); open(ref) }} /></>}
    </Modal>}
    {approval && <ApprovalDialog item={approval} audit={state.audit} files={files} startJob={startJob} close={() => setApproval(null)} />}
  </>
}

function FieldGrid({ kind, rows, open }: { kind: string; rows: FieldRow[]; open: OpenEvidence }) {
  const columns = kind === 'Organoleptic' ? ['Sample', 'Scores', 'Total', 'Category', 'Evidence']
    : kind === 'Sanitary' ? ['Stall', 'Checklist item', 'Compliance', 'Evidence']
      : ['Stall', 'Period', 'Workbook date', 'Parameter', 'Recorded', 'Normalized', 'Evidence']
  return <Grid columns={columns} rows={rows.map(row => {
    const cells = kind === 'Organoleptic' ? [row.sample, row.scores?.join(', '), display(row.total), display(row.category)]
      : kind === 'Sanitary' ? [row.stall, row.item, row.score === 1 ? 'Yes' : row.score === 0 ? 'No' : 'Unknown']
        : [row.stall, row.period, display(row.date), row.parameter, display(row.original), display(row.value)]
    return [...cells, <EvidenceLinks items={row.evidence.slice(0, 1)} open={open} />]
  })} />
}

const MANUSCRIPT_TABS = ['Document', 'Findings', 'Alignment', 'References', 'Version history'] as const

export function Manuscript({ state, files, profile, open, startJob, upload }: Screens) {
  const [tab, setTab] = useState<(typeof MANUSCRIPT_TABS)[number]>('Document')
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState<Issue | null>(null)
  const [approval, setApproval] = useState<Approval | null>(null)
  const [previous, setPrevious] = useState('')
  const current = state.snapshot.manuscript
  const source = useQuery({ queryKey: ['file', current], queryFn: () => api<ExtractedSource>('/files/' + current), enabled: !!current })
  const issues = (state.snapshot.issues || []).filter(item => item.id.startsWith('MAN-'))
  const diff = useQuery({ queryKey: ['diff', previous, current], enabled: !!previous && !!current && tab === 'Version history',
    queryFn: () => api<{ kind: string; before: { file: string; id: string; text: string }[]; after: { file: string; id: string; text: string }[] }[]>(
      '/manuscript/compare?before=' + previous + '&after=' + current) })
  return <>
    <Heading title="Manuscript">Review the current draft and trace each finding to its original passage.</Heading>
    <div className="actions"><button className="btn" onClick={() => upload('manuscript')}><FileText size={16} /> Upload revision</button></div>
    <Tabs values={MANUSCRIPT_TABS} value={tab} onChange={setTab} tour="manuscript-tabs" />
    {tab === 'Document' && <Panel title={source.data?.name || 'Current document'}>
      {source.data ? <SourceView key={source.data.id} source={source.data} />
        : current && source.isPending ? <LoadingState label="Opening manuscript…" />
          : source.isError ? <Notice tone="danger">{source.error.message}</Notice>
            : <p className="muted">Import a manuscript to inspect its passages.</p>}
    </Panel>}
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
