import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, BookOpen, ChartNoAxesColumnIncreasing, Check, ChevronRight, CircleHelp, ClipboardCheck,
  Database, FileText, FlaskConical, GraduationCap, Link2, LockKeyhole, MessageCircle, Send } from 'lucide-react'
import { api, post, type Evidence } from './api'
import { ApprovalDialog, type Approval } from './approval'
import type { Literature, ResearchTask } from './domain'
import { IssueDialog, type Screens } from './research'
import { EvidenceLinks, Grid, Heading, LoadingState, Modal, Notice, Panel, Tabs, Tag, type OpenEvidence } from './ui'

const ROADMAP_TABS = ['By phase', 'Ready now', 'Checklist', 'Dependencies'] as const
const DEFENSE_PATH = [
  { id: 'lab-approval', phase: 2, label: 'Check lab records', icon: FlaskConical },
  { id: 'dataset', phase: 3, label: 'Approve the dataset', icon: Database },
  { id: 'statistics', phase: 4, label: 'Verify statistics', icon: ChartNoAxesColumnIncreasing },
  { id: 'discussion', phase: 6, label: 'Review the results', icon: FileText },
  { id: 'manuscript-final', phase: 7, label: 'Finish the thesis', icon: ClipboardCheck },
  { id: 'final-audit', phase: 8, label: 'Prepare for defense', icon: GraduationCap },
] as const
const TASK_STATUS: Record<string, string> = {
  Actionable: 'Ready to start', Blocked: 'Waiting on another task',
  'Awaiting evidence': 'Waiting for evidence', Verified: 'Verified',
}
const taskStatus = (status: string) => TASK_STATUS[status] || status

export function Roadmap(props: Screens) {
  const { state, open, files, startJob, upload, go } = props
  const data = state.snapshot.roadmap
  const [tab, setTab] = useState<(typeof ROADMAP_TABS)[number]>('By phase')
  const [selectedPhase, setSelectedPhase] = useState<number | null>(null)
  const [chosen, setChosen] = useState<ResearchTask | null>(null)
  const [approval, setApproval] = useState<Approval | null>(null)
  const [waiting, setWaiting] = useState<ResearchTask | null>(null)
  const [why, setWhy] = useState('')
  const [waitError, setWaitError] = useState('')
  if (!data) return <Heading title="Research roadmap">Import research materials to establish your first set of tasks.</Heading>
  const next = data.tasks.find(task => task.id === data.next)
  const phase = data.phases.find(item => item.number === (selectedPhase ?? next?.phase)) || data.phases[0]
  const phaseTasks = data.tasks.filter(task => task.phase === phase.number)
  const readyTasks = data.tasks.filter(task => task.status === 'Actionable')
  const sideTasks = ['scope', 'rrl', 'field', 'plan'].map(id => readyTasks.find(task => task.id === id))
    .filter((task): task is ResearchTask => !!task && task.id !== next?.id).slice(0, 3)
  const showTask = (task: ResearchTask) => {
    if (task.status === 'Awaiting evidence') { setWaiting(task); setWhy(''); setWaitError('') }
    else setChosen(task)
  }
  async function waitForEvidence() {
    if (!waiting) return
    const resume = waiting.status === 'Awaiting evidence'
    try {
      const result = await post<{ job: string }>('/decisions', { audit: state.audit, kind: 'task', target: waiting.id,
        state: resume ? 'resumed' : 'awaiting_evidence', note: resume ? 'Researcher resumed the task.' : why, value: {} })
      startJob(result.job); setWaiting(null)
    } catch (failure) { setWaitError((failure as Error).message) }
  }
  const taskTitle = (id: string) => data.tasks.find(task => task.id === id)?.title || id
  const approvals: Record<string, Approval> = {
    'lab-approval': { kind: 'scientific', target: 'laboratory-validation', title: 'Approve laboratory review' },
    dataset: { kind: 'dataset', target: 'analysis', title: 'Approve analysis dataset' },
    plan: { kind: 'analysis_plan', target: 'paired', title: 'Approve analysis plan' },
  }
  return <>
    <Heading title="Research roadmap">{data.verified} of {data.total} tasks verified. Follow the main path or pick another task that’s ready.</Heading>
    {next && <Panel className="next roadmap-next"><span className="eyebrow">Do this next</span><h2>{next.title}</h2>
      <p>{next.issue?.actual || next.requirements}</p>
      {next.issue && <p className="small">{next.id === 'LAB-001'
        ? 'Look for the lab inventory and check whether the total includes control plates.'
        : next.requirements}</p>}
      <div className="actions"><button className="btn primary" onClick={() => showTask(next)}>Start task <ArrowRight size={15} /></button>
        {next.issue && <button className="btn" onClick={() => { setWaiting(next); setWhy(''); setWaitError('') }}>Waiting for evidence</button>}</div></Panel>}
    <Panel title="Path to defense" className="path-panel">
      <ol className="defense-path" aria-label="Path to defense" data-tour-anchor="roadmap-path">{DEFENSE_PATH.map(({ id, phase: number, label, icon: Icon }, index) => {
        const task = data.tasks.find(item => item.id === id)
        const current = number === next?.phase
        const complete = task?.status === 'Verified'
        const status = complete ? 'Verified' : current ? 'Work here now' : task?.status === 'Blocked' ? 'Waiting' : taskStatus(task?.status || 'Unavailable')
        return <li key={id}>
          <button type="button" className="path-step" aria-controls={tab === 'By phase' ? 'roadmap-phase' : undefined}
            aria-pressed={tab === 'By phase' && number === phase.number}
            data-current={current} onClick={() => {
              setSelectedPhase(number); setTab('By phase')
              requestAnimationFrame(() => document.getElementById('roadmap-phase')?.scrollIntoView({ block: 'nearest' }))
            }}>
            <span className="path-icon"><Icon size={20} aria-hidden /></span>
            <span className="path-copy"><strong>{label}</strong><span className="path-status">
              {complete ? <Check size={12} /> : status === 'Waiting' ? <LockKeyhole size={11} /> : null}{status}
            </span></span>
          </button>
          {index !== DEFENSE_PATH.length - 1 && <ChevronRight className="path-arrow" size={15} aria-hidden />}
        </li>
      })}</ol>
      <p className="small muted path-caption">Select a step to see its tasks. The Dependencies tab shows what needs to happen first.</p>
      {sideTasks.length > 0 && <div className="parallel-work"><h3>Work you can do in parallel</h3>
        <div className="actions">{sideTasks.map(task => <button className="btn text" key={task.id} onClick={() => showTask(task)}>
          {task.id === 'scope' ? 'Document the actual sampling' : task.id === 'rrl' ? 'Review the literature' :
            task.id === 'field' ? 'Check the field records' : 'Review the statistical plan'} <ArrowRight size={14} />
        </button>)}</div>
      </div>}
    </Panel>
    <Tabs values={ROADMAP_TABS} value={tab} onChange={setTab} />
    {tab === 'By phase' && <Panel className="stack">
      <div className="roadmap-phase-header" id="roadmap-phase">
        <div><h2>{phase.name}</h2><p className="small muted">{phase.verified} of {phase.total} tasks verified</p></div>
        <label className="field">Show tasks for<select value={phase.number} onChange={event => setSelectedPhase(Number(event.target.value))}>
          {data.phases.map(item => <option key={item.number} value={item.number}>{item.name}</option>)}
        </select></label>
      </div>
      <ul className="rows">{phaseTasks.map(task => <li key={task.id} className="row roadmap-task">
        <button className="btn text" onClick={() => showTask(task)}>{task.title}<ChevronRight size={15} /></button>
        <Tag text={taskStatus(task.status)} tone={task.status === 'Verified' ? 'good' : task.status === 'Actionable' ? 'info' : 'warn'} />
      </li>)}</ul>
    </Panel>}
    {tab !== 'By phase' && <Panel title={tab}><Grid columns={tab === 'Dependencies' ? ['Task', 'Do this first', 'Status'] : ['Task', 'Phase', 'Status']}
      rows={(tab === 'Ready now' ? readyTasks : data.tasks).map(task => [
        <button className="btn text" onClick={() => showTask(task)}>{task.title}</button>,
        tab === 'Dependencies' ? task.dependencies.map(taskTitle).join(' · ') || '—' : data.phases[task.phase - 1].name,
        <Tag text={taskStatus(task.status)} />,
      ])} /></Panel>}
    {chosen?.issue && <IssueDialog item={chosen.issue} open={open} close={() => setChosen(null)} startJob={startJob}
      context={{ files, audit: state.audit, upload }} />}
    {chosen && !chosen.issue && <Modal title={chosen.title} onClose={() => setChosen(null)}>
      <Tag text={taskStatus(chosen.status)} /><h3>What to do</h3><p>{chosen.requirements}</p>
      {chosen.blocked_by.length > 0 && <Notice tone="warn">Complete {chosen.blocked_by.map(taskTitle).join(' · ')} first.</Notice>}
      {chosen.status === 'Actionable' && <div className="actions">
        {(chosen.manual || approvals[chosen.id]) && <button className="btn primary" onClick={() => {
          setApproval(approvals[chosen.id] || { kind: 'task', target: chosen.id, title: 'Verify ' + chosen.title.toLowerCase() }); setChosen(null)
        }}>Record review</button>}
        {chosen.id === 'import' ? <button className="btn" onClick={() => { setChosen(null); upload() }}>Upload material</button>
          : <button className="btn" onClick={() => { setChosen(null); go(chosen.phase === 2 || chosen.phase === 3 ? 'Dataset' : chosen.phase === 4 ? 'Statistics' : chosen.phase === 8 ? 'Workspace' : 'Manuscript') }}>Open workspace</button>}
      </div>}
    </Modal>}
    {approval && <ApprovalDialog item={approval} audit={state.audit} files={files} startJob={startJob} close={() => setApproval(null)} />}
    {waiting && <Modal title={waiting.title} onClose={() => setWaiting(null)}>
      {waiting.status === 'Awaiting evidence' ? <Notice tone="warn">{waiting.waiting_reason}</Notice>
        : <label className="field">Evidence you are waiting for<textarea value={why} onChange={event => setWhy(event.target.value)} /></label>}
      {waitError && <Notice tone="danger">{waitError}</Notice>}
      <button className="btn primary" disabled={waiting.status !== 'Awaiting evidence' && why.trim().length < 3} onClick={() => void waitForEvidence()}>
        {waiting.status === 'Awaiting evidence' ? 'Resume task' : 'Save and continue with other tasks'}</button>
    </Modal>}
  </>
}

interface Answer {
  id: string; question: string; answer: string; sources: Evidence[]; task: string | null; proposals: string[]
  provider: string; context?: string; stale: boolean; audit: string | null
}
const prompts = ['What should I fix next?', 'Why are my dilution counts flagged?', 'Can I finalize my results?', 'What is missing from my RRL?', 'What might panelists ask?']
const asksForRevision = (question: string) =>
  /\b(rewrite|reword|revise|draft|suggest)\b.*\b(thesis|manuscript|paragraph|section|objective|sentence|wording)\b/i.test(question)

export function Ask({ state, files, open, go, upload, startJob, context = 'Ask KIESIS', embedded = false }:
  Screens & { context?: string; embedded?: boolean }) {
  const queryClient = useQueryClient()
  const history = useQuery({ queryKey: ['assistant-history'], queryFn: () => api<Answer[]>('/assistant/history') })
  const providers = useQuery({ queryKey: ['providers'], queryFn: () => api<Record<string, boolean>>('/assistant/settings') })
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [provider, setProvider] = useState('offline')
  const [attachment, setAttachment] = useState('')
  const [consent, setConsent] = useState(false)
  const [proposal, setProposal] = useState<{ text: string; sources: Evidence[] } | null>(null)
  const [issue, setIssue] = useState('')
  const [draft, setDraft] = useState<Approval | null>(null)
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const answer = await post<Answer>('/assistant/ask', { question, provider, consent, attachment: attachment || null, context })
      queryClient.setQueryData<Answer[]>(['assistant-history'], previous => [...(previous || []), answer].slice(-100))
      setQuestion(''); setConsent(false)
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  const suggestions = embedded
    ? [`Explain the ${context} screen`, 'What should I fix next?', 'Can I finalize my results?', 'What might panelists ask?']
    : prompts
  return <>
    {!embedded && <Heading title="Ask KIESIS">Ask about the current audit, source records, next research tasks, or preparation for defense.</Heading>}
    <Panel title={embedded ? `Ask about ${context}` : 'Ask a research question'} className="stack">
      <div className="actions">{suggestions.map(item => <button key={item} className="btn" onClick={() => setQuestion(item)}><CircleHelp size={14} />{item}</button>)}</div>
      <form onSubmit={submit} className="stack">
        <label className="field" data-tour-anchor={embedded ? undefined : 'ask-question'}>Question<textarea value={question} onChange={event => setQuestion(event.target.value)} required autoFocus={embedded} /></label>
        <div className="two-col"><label className="field">Answer mode<select value={provider} onChange={event => { setProvider(event.target.value); setConsent(false) }}>
          <option value="offline">Offline evidence and guidance</option><option value="ollama" disabled={!providers.data?.ollama}>Ollama local model</option>
          <option value="openai" disabled={!providers.data?.openai}>OpenAI-compatible</option><option value="gemini" disabled={!providers.data?.gemini}>Gemini</option>
        </select></label><label className="field">Reference an imported file<select value={attachment} onChange={event => setAttachment(event.target.value)}>
          <option value="">No attachment</option>{files.filter(file => file.extracted && (file.role !== 'dataset' || file.active)).map(file => <option key={file.id} value={file.id}>{file.name}</option>)}
        </select></label></div>
        {['openai', 'gemini'].includes(provider) && <label className="small"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> Send the question and selected evidence excerpts to the chosen provider.</label>}
        {error && <Notice tone="danger">{error}</Notice>}
        {busy && <LoadingState label="Looking up evidence for your question…" compact />}
        <div className="actions"><button className="btn primary" disabled={busy || question.trim().length < 3 || ['openai', 'gemini'].includes(provider) && !consent}><Send size={15} />{busy ? 'Checking evidence…' : 'Ask KIESIS'}</button>
          <button className="btn" type="button" onClick={() => upload('other evidence')}><Link2 size={15} /> Import supporting file</button></div>
      </form>
    </Panel>
    {history.isPending && <LoadingState label="Opening conversation history…" compact />}
    {history.isError && <Notice tone="danger">{history.error.message}</Notice>}
    {[...(history.data || [])].reverse().map(answer => <Panel key={answer.id} title={answer.question} className="stack">
      <div className="actions">
        <Tag text={answer.provider === 'offline' ? 'Project evidence' : 'AI draft · check evidence'} />
        {answer.context && <Tag text={`Context: ${answer.context}`} />}
      </div>
      {!answer.context && <Notice tone="warn">This saved response predates screen context. Verify its claims against the sources or ask again for a fresh answer.</Notice>}
      {(answer.stale || answer.audit !== state.audit) && <Notice tone="warn">This answer used an earlier set of files or decisions.</Notice>}
      <p>{answer.answer}</p>
      {answer.sources.slice(0, 5).map((item, index) => <div className="assistant-source" key={item.file + item.locator + index}>
        <p className="small muted">{item.title || item.label || 'Project source'}{item.section ? ` · ${item.section}` : ''}</p>
        {item.text && <blockquote className="notice small">{item.text}</blockquote>}
        <EvidenceLinks items={[item]} open={open} />
      </div>)}
      {answer.task && <div><button className="btn" onClick={() => go(answer.task === 'statistics' ? 'Statistics' : 'Roadmap')}>Open related work</button></div>}
      {asksForRevision(answer.question) && answer.proposals.map((text, index) => <div className="notice" key={index}><div className="stack"><p>{text}</p>
        <button className="btn" onClick={() => { setIssue(''); setProposal({ text, sources: answer.sources }) }}>Use as a draft revision</button></div></div>)}
    </Panel>)}

    {proposal && <Modal title="Attach proposal to a finding" onClose={() => setProposal(null)}>
      <label className="field">Manuscript finding<select value={issue} onChange={event => setIssue(event.target.value)}>
        <option value="">Choose finding</option>{(state.snapshot.issues || []).filter(item => item.id.startsWith('MAN-') && item.status !== 'resolved').map(item =>
          <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <button className="btn primary" disabled={!issue} onClick={() => {
        const finding = state.snapshot.issues?.find(item => item.id === issue)
        setDraft({ kind: 'revision', target: issue, title: 'Review suggested wording', text: proposal.text,
          evidence: [...(finding?.evidence || []), ...proposal.sources] }); setProposal(null)
      }}>Continue</button>
    </Modal>}
    {draft && <ApprovalDialog item={draft} audit={state.audit} files={files} startJob={startJob} close={() => setDraft(null)} />}
  </>
}

export function AssistantLauncher({ page, ...screens }: Screens & { page: string }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.assistant-dialog textarea')?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])
  return <>
    <button type="button" className="assistant-launcher" aria-label="Ask KIESIS about current screen"
      title={`Ask KIESIS about ${page}`} onClick={() => setOpen(true)}>
      <MessageCircle size={18} aria-hidden /><span>Ask KIESIS</span>
    </button>
    {open && <Modal title="Ask KIESIS" onClose={() => setOpen(false)} className="assistant-dialog">
      <div className="assistant-dialog-content">
        <p className="assistant-context">Screen context: <strong>{page}</strong>. Answers use project evidence where available; verify the linked sources.</p>
        <Ask {...screens} context={page} embedded />
      </div>
    </Modal>}
  </>
}

export function References({ data, open, review }: { data: Literature | undefined; open: OpenEvidence; review: (item: Approval) => void }) {
  const [filter, setFilter] = useState('')
  const [view, setView] = useState<'Citation matches' | 'Bibliography' | 'RRL coverage'>('Citation matches')
  const [lookup, setLookup] = useState<string | null>(null)
  return <div className="stack">
    <Tabs values={['Citation matches', 'Bibliography', 'RRL coverage']} value={view} onChange={setView} />
    <label className="field">Filter references<input type="search" value={filter} onChange={event => setFilter(event.target.value)} /></label>
    {view === 'Citation matches' && <Grid columns={['Citation', 'Bibliography check', 'Claim support', 'Evidence']} rows={(data?.citations || [])
      .filter(row => (row.text + row.status).toLowerCase().includes(filter.toLowerCase())).slice(0, 160).map(row => [
        row.text, row.status, <button className="btn text" onClick={() => review({ kind: 'citation', target: row.id, title: 'Review claim support', text: row.claim })}>{row.support}</button>,
        <EvidenceLinks items={row.evidence} open={open} />,
      ])} />}
    {view === 'Bibliography' && <Grid columns={['Entry', 'Match status', 'Evidence', 'Metadata']} rows={(data?.entries || [])
      .filter(row => row.text.toLowerCase().includes(filter.toLowerCase())).map(row => [
        row.text, row.status, <EvidenceLinks items={row.evidence} open={open} />,
        row.doi ? <button className="btn text" onClick={() => setLookup(row.doi)}><BookOpen size={14} /> Verify DOI</button> : 'DOI unavailable',
      ])} />}
    {view === 'RRL coverage' && <Grid columns={['Topic', 'Coverage', 'Evidence']} rows={(data?.topics || [])
      .filter(row => row.topic.toLowerCase().includes(filter.toLowerCase())).map(row => [
        row.topic, row.status, <EvidenceLinks items={row.evidence} open={open} />,
      ])} />}
    {lookup && <Lookup doi={lookup} close={() => setLookup(null)} />}
  </div>
}

function Lookup({ doi, close }: { doi: string; close: () => void }) {
  const [provider, setProvider] = useState('crossref')
  const [consent, setConsent] = useState(false)
  const [result, setResult] = useState<{ metadata: { title: string; authors: string[]; year: string }; claim: string } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <Modal title="Verify public reference metadata" onClose={close}><code>{doi}</code>
    <label className="field">Service<select value={provider} onChange={event => setProvider(event.target.value)}>
      <option value="crossref">Crossref</option><option value="openalex">OpenAlex</option><option value="pubmed">PubMed</option></select></label>
    <label className="small"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> Send this public DOI to the selected service.</label>
    <button className="btn primary" disabled={!consent || busy} onClick={async () => {
      setError(''); setBusy(true)
      try { setResult(await post('/references/verify', { doi, provider, consent })) }
      catch (failure) { setError((failure as Error).message) }
      finally { setBusy(false) }
    }}>{busy ? 'Looking up DOI…' : 'Verify metadata'}</button>
    {error && <Notice tone="danger">{error}</Notice>}
    {result && <div className="stack"><h3>{result.metadata.title}</h3><p>{result.metadata.authors.join(', ')} · {result.metadata.year}</p><Tag text={result.claim} /></div>}
  </Modal>
}
