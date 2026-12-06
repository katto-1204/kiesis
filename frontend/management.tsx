import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FileCheck2, HardDriveDownload } from 'lucide-react'
import { api, post, type Evidence } from './api'
import { ApprovalDialog, type Approval } from './approval'
import type { Decision, ResearchTask } from './domain'
import type { Screens } from './research'
import { EvidenceLinks, Grid, Heading, LoadingState, Notice, Panel, Tabs, Tag, type OpenEvidence } from './ui'
import { FileList } from './workspace'

const TABS = ['Files', 'Evidence', 'Research decisions', 'Adviser feedback', 'Reports', 'Defense preparation', 'Settings'] as const
export const reports: Record<string, string> = {
  audit: 'Thesis alignment audit', corrections: 'Manuscript revision and correction report', dataset: 'Dataset validation report',
  laboratory: 'Laboratory quality control report', reconciliation: 'Plate inventory reconciliation', statistics: 'Statistical analysis report',
  alignment: 'Objective alignment matrix', roadmap: 'Research roadmap and progress', issues: 'Outstanding issues',
  adviser: 'Adviser meeting summary', defense: 'Defense preparation package', discussion: 'Results and discussion draft', revision: 'Approved manuscript copy',
}

export function Workspace({ state, profile, files, open, upload, startJob }: Screens) {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Files')
  const [approval, setApproval] = useState<Approval | null>(null)
  const history = useQuery({ queryKey: ['decisions', state.audit], queryFn: () => api<Decision[]>('/decisions'),
    enabled: tab === 'Research decisions' || tab === 'Adviser feedback' })
  const adviser = tab === 'Adviser feedback'
  return <>
    <Heading title="Workspace">{profile.researcher} · {profile.institution}</Heading>
    <Tabs values={TABS} value={tab} onChange={setTab} />
    {tab === 'Files' && <Panel title="Research files" className="stack"><div><button className="btn primary" onClick={() => upload()}>Import files</button></div>
      <FileList files={files} open={open} startJob={startJob} /></Panel>}
    {tab === 'Evidence' && <Panel title="Supporting evidence" className="stack">
      <div className="actions"><button className="btn" onClick={() => upload('laboratory evidence')}>Add laboratory evidence</button>
        <button className="btn" onClick={() => upload('literature')}>Add literature</button><button className="btn" onClick={() => upload('other evidence')}>Add supporting file</button></div>
      <FileList files={files.filter(file => !['manuscript', 'dataset', 'historical audit'].includes(file.role))} open={open} startJob={startJob} /></Panel>}
    {(tab === 'Research decisions' || adviser) && <Panel title={tab} className="stack">
      <div className="actions">{adviser ? <>
        <button className="btn" onClick={() => upload('adviser feedback')}>Attach adviser feedback</button>
        <button className="btn" onClick={() => setApproval({ kind: 'adviser', target: 'adviser feedback', title: 'Record adviser feedback' })}>Record feedback</button>
        <button className="btn" onClick={() => setApproval({ kind: 'adviser', target: 'defense approval', title: 'Record adviser approval' })}>Record adviser approval</button>
      </> : <button className="btn primary" onClick={() => setApproval({ kind: 'scientific', target: '', title: 'Record research decision' })}>New research decision</button>}</div>
      {history.isError && <Notice tone="danger">{history.error.message}</Notice>}
      {history.isPending && <LoadingState label={adviser ? 'Loading adviser feedback…' : 'Loading recorded decisions…'} compact />}
      {history.data && <Grid columns={['Decision', 'Status', 'Rationale', 'Evidence', 'Recorded']} rows={history.data
        .filter(row => !adviser || row.kind === 'adviser').reverse().map(row => [
          row.target, <Tag text={row.state} />, row.note, <EvidenceLinks items={row.evidence} open={open} />, new Date(row.created).toLocaleString(),
        ])} />}
    </Panel>}
    {tab === 'Reports' && <ReportPanel audit={state.audit} stale={state.stale} approved={state.snapshot.statistics?.status === 'Approved'} />}
    {tab === 'Defense preparation' && <DefensePanel audit={state.audit} open={open} />}
    {tab === 'Settings' && <Settings />}
    {approval && <ApprovalDialog item={approval} audit={state.audit} files={files} startJob={startJob} close={() => setApproval(null)} />}
  </>
}

function ReportPanel({ audit, stale, approved }: { audit: string | null; stale: boolean; approved: boolean }) {
  const queryClient = useQueryClient()
  const [kind, setKind] = useState('audit')
  const [format, setFormat] = useState('docx')
  const [final, setFinal] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [latest, setLatest] = useState<{ name: string; download: string } | null>(null)
  const list = useQuery({ queryKey: ['reports'], queryFn: () => api<{ id: string; name: string; basis: string; created: string }[]>('/reports') })
  const draft = useQuery({ queryKey: ['discussion', audit], enabled: !!audit && kind === 'discussion',
    queryFn: () => api<{ status: string; objectives: string[][] }>('/reports/discussion') })
  async function generate(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const result = await post<{ name: string; download: string }>('/reports/generate', { kind, format, final })
      setLatest(result); void queryClient.invalidateQueries({ queryKey: ['reports'] })
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  return <div className="stack">
    <Panel title="Generate a research report" className="stack">
      <form className="stack" onSubmit={generate}>
        <div className="two-col"><label className="field">Report<select value={kind} onChange={event => { setKind(event.target.value); setFormat('docx'); setFinal(false) }}>
          {Object.entries(reports).map(([value, title]) => <option key={value} value={value}>{title}</option>)}</select></label>
          <label className="field">Format<select value={format} onChange={event => setFormat(event.target.value)}>
            <option value="docx">Word document</option>{kind !== 'revision' && <><option value="pdf">PDF</option><option value="xlsx">Excel workbook</option><option value="csv">CSV</option></>}
          </select></label></div>
        {approved && kind !== 'revision' && <label className="small"><input type="checkbox" checked={final} onChange={event => setFinal(event.target.checked)} /> Export as an approved research output</label>}
        {stale && <Notice tone="warn">Complete the current audit before exporting.</Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
        {busy && <LoadingState label="Preparing your report…" detail="KIESIS is gathering the current results and their sources." compact />}
        <div className="actions"><button className="btn primary" disabled={!audit || stale || busy}><FileCheck2 size={16} /> {busy ? 'Generating…' : 'Generate report'}</button>
          {latest && <a className="btn" href={latest.download}><Download size={16} /> Download {latest.name}</a>}</div>
      </form>
    </Panel>
    {draft.data && <Panel title="Discussion preview" className="stack"><Tag text={draft.data.status} />
      {draft.data.objectives.map(([title, body]) => <div key={title}><h3>{title}</h3><p className="small">{body}</p></div>)}</Panel>}
    {kind === 'discussion' && audit && draft.isPending && <LoadingState label="Opening the discussion draft…" />}
    {kind === 'discussion' && draft.isError && <Notice tone="danger">{draft.error.message}</Notice>}
    <Panel title="Report history">
      {list.isPending && <LoadingState label="Loading previous reports…" compact />}
      {list.isError && <Notice tone="danger">{list.error.message}</Notice>}
      {list.data && <Grid columns={['Report', 'Audit', 'Created', 'Download']} rows={list.data.map(row => [
      row.name, row.basis === audit && !stale ? 'Current' : 'Earlier audit', new Date(row.created).toLocaleString(),
      <a className="btn text" href={'/api/reports/' + row.id + '/download'}>Download</a>,
    ])} />}</Panel>
  </div>
}

function DefensePanel({ audit, open }: { audit: string | null; open: OpenEvidence }) {
  const query = useQuery({ queryKey: ['defense', audit], enabled: !!audit, queryFn: () =>
    api<{ ready: boolean; adviser_approval: boolean; summary: string; analysis: string; outline: string[];
      questions: { question: string; answer: string; evidence: Evidence[] }[]; checklist: ResearchTask[] }>('/defense') })
  const data = query.data
  if (query.isError) return <Notice tone="danger">{query.error.message}</Notice>
  if (audit && query.isPending) return <LoadingState label="Preparing your defense checklist…" />
  if (!data) return <Panel title="Defense preparation"><p>Run an audit to generate the current defense review.</p></Panel>
  return <div className="stack">
    <Panel title="Defense readiness" className="stack"><div className="actions">
      <Tag text={data.ready ? 'Software checklist verified' : 'Research requirements pending'} /><Tag text={data.adviser_approval ? 'Adviser approval recorded' : 'Adviser approval pending'} /></div>
      <p>{data.summary} {data.analysis}</p></Panel>
    <div className="two-col"><Panel title="Possible panel questions" className="stack defense-qa">{data.questions.map(row =>
      <details key={row.question}><summary>{row.question}</summary><p className="small mt-2">{row.answer}</p><EvidenceLinks items={row.evidence} open={open} /></details>)}</Panel>
      <Panel title="Presentation outline"><ol className="list-decimal pl-5 stack small">{data.outline.map(item => <li key={item}>{item}</li>)}</ol></Panel></div>
    <Panel title="Remaining requirements"><Grid columns={['Requirement', 'Status', 'Verification']} rows={data.checklist.map(row =>
      [row.title, <Tag text={row.status} />, row.requirements])} /></Panel>
  </div>
}

function Settings() {
  const queryClient = useQueryClient()
  const providers = useQuery({ queryKey: ['providers'], queryFn: () => api<Record<string, boolean>>('/assistant/settings') })
  const [selected, setSelected] = useState<File | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  async function restore(event: FormEvent) {
    event.preventDefault(); setError(''); setSuccess('')
    if (!selected || !confirm) return
    setBusy(true)
    const form = new FormData()
    form.append('archive', selected); form.append('confirm', 'true')
    try {
      const result = await post<{ restored: boolean; recovery: string }>('/workspace/restore', form)
      setSuccess('Workspace restored. Recovery copy saved as ' + result.recovery + '.'); setConfirm(false); setSelected(null)
      await queryClient.invalidateQueries()
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  return <div className="stack">
    <Panel title="Research assistant providers" className="stack">
      <p className="small">Offline evidence search is available with local research files. Optional provider credentials are configured through the Windows launch environment.</p>
      <Grid columns={['Provider', 'Configuration']} rows={Object.entries(providers.data || {}).map(([name, configured]) => [
        name === 'openai' ? 'OpenAI-compatible' : name[0].toUpperCase() + name.slice(1),
        <Tag text={configured ? 'Available' : 'Setup required'} tone={configured ? 'good' : 'info'} />,
      ])} />
    </Panel>
    <Panel title="Backup and restore" className="stack">
      <div><a href="/api/workspace/backup" className="btn"><HardDriveDownload size={16} /> Download workspace backup</a></div>
      <form className="stack" onSubmit={restore}>
        <label className="field">Restore a KIESIS backup<input type="file" accept=".zip" onChange={event => setSelected(event.target.files?.[0] || null)} /></label>
        {selected && <label className="small"><input type="checkbox" checked={confirm} onChange={event => setConfirm(event.target.checked)} /> Replace the current workspace with this backup.</label>}
        {error && <Notice tone="danger">{error}</Notice>}{success && <Notice>{success}</Notice>}
        <div><button className="btn" disabled={!selected || !confirm || busy}>{busy ? 'Restoring…' : 'Restore backup'}</button></div>
      </form>
    </Panel>
  </div>
}
