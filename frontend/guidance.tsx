import { useEffect, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, BookOpen, ChartNoAxesColumnIncreasing, Check, ChevronLeft, ChevronRight, CircleHelp, ClipboardCheck,
  Database, FileText, FlaskConical, GraduationCap, Link2, LockKeyhole, MessageCircle, ScanLine, Send, Sparkles, Target } from 'lucide-react'
import { api, post, type Evidence } from './api'
import { ApprovalDialog, type Approval } from './approval'
import type { Literature, ResearchTask, RoadmapResult } from './domain'
import { IssueDialog, type Screens } from './research'
import { EvidenceLinks, Grid, Heading, LoadingState, Modal, Notice, Panel, Tabs, Tag, type OpenEvidence } from './ui'
import type { Page } from './workspace'

const ROADMAP_TABS = ['By phase', 'Ready now', 'Checklist', 'Dependencies'] as const
const PHASE_ICONS = [Target, FlaskConical, Database, ChartNoAxesColumnIncreasing, BookOpen, FileText, ClipboardCheck, GraduationCap]
const PARALLEL_LABELS: Record<string, string> = {
  scope: 'Document the actual sampling', rrl: 'Review the literature', field: 'Check the field records', plan: 'Review the statistical plan',
}
const TASK_STATUS: Record<string, string> = {
  Actionable: 'Ready to start', Blocked: 'Waiting on another task',
  'Awaiting evidence': 'Waiting for evidence', Verified: 'Verified',
}
const taskStatus = (status: string) => TASK_STATUS[status] || status
const taskTone = (status: string) => status === 'Verified' ? 'good' : status === 'Actionable' ? 'info' : 'warn'

function PhaseConnections({ phases, number, tasksById, selectPhase }: {
  phases: RoadmapResult['phases']; number: number
  tasksById: ReadonlyMap<string, ResearchTask>; selectPhase: (number: number) => void
}) {
  const incoming = new Set<number>()
  const outgoing = new Set<number>()
  for (const task of tasksById.values()) {
    for (const id of task.dependencies) {
      const source = tasksById.get(id)
      if (!source || source.phase === task.phase) continue
      if (task.phase === number) incoming.add(source.phase)
      if (source.phase === number) outgoing.add(task.phase)
    }
  }
  const current = phases.find(phase => phase.number === number)
  if (!current || (!incoming.size && !outgoing.size)) return null

  function connectedPhases(numbers: ReadonlySet<number>, label: string) {
    return <div className="phase-connection-group">
      <p>{label}</p>
      <ul>{phases.filter(phase => numbers.has(phase.number)).map(phase => <li key={phase.number}>
        <button type="button" onClick={() => selectPhase(phase.number)}>
          {phase.name}<ChevronRight size={14} aria-hidden />
        </button>
      </li>)}</ul>
    </div>
  }

  return <figure className="phase-connections">
    <figcaption><strong>How this phase connects</strong><span className="small muted">Arrows show where one phase uses work from another.</span></figcaption>
    <div className="phase-connection-diagram">
      {incoming.size > 0 && <>{connectedPhases(incoming, 'Uses work from')}<ArrowRight className="phase-connection-arrow" size={21} aria-hidden /></>}
      <div className="phase-connection-group phase-connection-current"><p>Selected phase</p><strong>{current.name}</strong></div>
      {outgoing.size > 0 && <><ArrowRight className="phase-connection-arrow" size={21} aria-hidden />{connectedPhases(outgoing, 'Feeds into')}</>}
    </div>
  </figure>
}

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
  const [saving, setSaving] = useState(false)
  if (!data) return <Heading title="Research roadmap">Import research materials to establish your first set of tasks.</Heading>
  const next = data.tasks.find(task => task.id === data.next)
  const phase = data.phases.find(item => item.number === (selectedPhase ?? next?.phase)) || data.phases[0]
  const phaseTasks = data.tasks.filter(task => task.phase === phase.number)
  const readyTasks = data.tasks.filter(task => task.status === 'Actionable')
  const sideTasks = Object.keys(PARALLEL_LABELS).flatMap(id => {
    const task = readyTasks.find(item => item.id === id)
    return task && task.id !== next?.id ? [task] : []
  })
  const nextPhase = data.phases.find(item => item.number === next?.phase)
  const tasksById = new Map(data.tasks.map(task => [task.id, task]))
  const phaseCounts = phaseTasks.reduce((counts, task) => {
    if (task.status === 'Actionable') counts.ready += 1
    if (task.status === 'Awaiting evidence') counts.evidence += 1
    if (task.status === 'Blocked') counts.blocked += 1
    return counts
  }, { ready: 0, evidence: 0, blocked: 0 })
  const showTask = (task: ResearchTask) => {
    if (task.status === 'Awaiting evidence') { setWaiting(task); setWhy(''); setWaitError('') }
    else setChosen(task)
  }
  async function waitForEvidence() {
    if (!waiting || saving) return
    const resume = waiting.status === 'Awaiting evidence'
    setSaving(true); setWaitError('')
    try {
      const result = await post<{ job: string }>('/decisions', { audit: state.audit, kind: 'task', target: waiting.id,
        state: resume ? 'resumed' : 'awaiting_evidence', note: resume ? 'Researcher resumed the task.' : why, value: {} })
      startJob(result.job); setWaiting(null)
    } catch (failure) { setWaitError((failure as Error).message) }
    finally { setSaving(false) }
  }
  const taskTitle = (id: string) => tasksById.get(id)?.title || id
  function selectPhase(number: number) {
    setSelectedPhase(number)
    if (tab !== 'By phase') setTab('By phase')
    requestAnimationFrame(() => document.getElementById('roadmap-phase')?.scrollIntoView({ block: 'nearest' }))
  }
  const approvals: Record<string, Approval> = {
    'lab-approval': { kind: 'scientific', target: 'laboratory-validation', title: 'Approve laboratory review' },
    dataset: { kind: 'dataset', target: 'analysis', title: 'Approve analysis dataset' },
    plan: { kind: 'analysis_plan', target: 'paired', title: 'Approve analysis plan' },
  }
  return <>
    <div className="planning-heading">
      <Heading title="Research roadmap">{data.verified} of {data.total} tasks verified</Heading>
      <button className="btn" onClick={() => go('Overview')}><ArrowLeft size={16} aria-hidden /> Back to overview</button>
    </div>
    <div className="roadmap-lead">
      {next ? <Panel className="next roadmap-next">
        <header className="overview-next-heading">
          <span className="planning-icon"><ClipboardCheck size={22} aria-hidden /></span>
          <div>
            <h2>{next.title}</h2>
            {nextPhase && <p className="small muted">{nextPhase.name}{state.stale && ' · Previous check'}</p>}
          </div>
        </header>
        <p>{next.issue?.actual || next.requirements}</p>
        <div className="actions"><button className="btn primary" onClick={() => showTask(next)}>Start task <ArrowRight size={15} aria-hidden /></button>
          {next.issue && <button className="btn" onClick={() => { setWaiting(next); setWhy(''); setWaitError('') }}>Waiting for evidence</button>}</div>
      </Panel> : <Panel title={data.defense_ready ? 'Defense checklist complete' : 'Tasks awaiting review'}>
        <p className="small muted">{data.defense_ready ? 'Review the defense package and adviser approval in Workspace.' : 'Open the checklist to see what evidence or prerequisites each task needs.'}</p>
      </Panel>}
      {sideTasks.length > 0 && <Panel title="Work you can do in parallel" className="roadmap-parallel">
        <ul>{sideTasks.map(task => <li key={task.id}>
          <button className="btn text" onClick={() => showTask(task)}>{PARALLEL_LABELS[task.id]} <ChevronRight size={15} aria-hidden /></button>
        </li>)}</ul>
      </Panel>}
    </div>
    <Panel title="Path to defense" className="roadmap-map">
      <p className="small muted">Select a phase to see its tasks. Open Dependencies to see what each task needs first.</p>
      <nav aria-label="Research phases" data-tour-anchor="roadmap-path">
        <ol className="roadmap-phases" aria-label="Path to defense">{data.phases.map(item => {
          const Icon = PHASE_ICONS[item.number - 1] || ClipboardCheck
          const phaseItems = data.tasks.filter(task => task.phase === item.number)
          const current = item.number === next?.phase
          const complete = item.total > 0 && item.verified === item.total
          const ready = phaseItems.filter(task => task.status === 'Actionable').length
          const waitingOnEvidence = phaseItems.some(task => task.status === 'Awaiting evidence')
          const phaseStatus = complete ? 'Verified' : current ? 'Current focus' : ready ? ready + ' ready to start'
            : waitingOnEvidence ? 'Waiting for evidence' : 'Waiting on tasks'
          return <li key={item.number}>
            <button className="roadmap-phase-step" type="button" aria-controls={tab === 'By phase' ? 'roadmap-phase' : undefined}
              aria-pressed={tab === 'By phase' && item.number === phase.number} data-current={current}
              onClick={() => selectPhase(item.number)}>
              <span className="planning-icon"><Icon size={19} aria-hidden /></span>
              <strong>{item.number}. {item.name}</strong>
              <span className="roadmap-phase-state">
                {complete ? <Check size={12} aria-hidden /> : !ready && !waitingOnEvidence ? <LockKeyhole size={11} aria-hidden /> : null}{phaseStatus}
              </span>
              <span className="small muted">{item.verified} of {item.total} verified</span>
              <progress className="phase-progress" aria-hidden="true" value={item.verified} max={item.total || 1} />
            </button>
          </li>
        })}</ol>
      </nav>
    </Panel>
    <Tabs values={ROADMAP_TABS} value={tab} onChange={setTab} label="Roadmap views" />
    <Panel className="stack roadmap-task-panel">
      <div className="roadmap-phase-header" id="roadmap-phase">
        {tab === 'By phase' ? <>
          <div><h2>{phase.name}</h2><p className="small muted">{phase.verified} of {phase.total} tasks verified</p></div>
          <div className="actions">
            {phaseCounts.ready > 0 && <Tag text={phaseCounts.ready + ' ready'} tone="info" />}
            {phaseCounts.evidence > 0 && <Tag text={phaseCounts.evidence + ' need evidence'} tone="warn" />}
            {phaseCounts.blocked > 0 && <Tag text={phaseCounts.blocked + ' waiting on tasks'} tone="warn" />}
          </div>
        </> : <div><h2>{tab}</h2>{tab === 'Dependencies' && <p className="small muted">Expand a task’s prerequisites to open the work it depends on.</p>}</div>}
      </div>
      {tab === 'Ready now' && !readyTasks.length && <p className="small muted">No tasks are ready to start.</p>}
      {tab === 'By phase' && <PhaseConnections phases={data.phases} number={phase.number} tasksById={tasksById} selectPhase={selectPhase} />}
      <ul className="roadmap-task-list">{(tab === 'By phase' ? phaseTasks : tab === 'Ready now' ? readyTasks : data.tasks).map(task =>
        <li key={task.id} className="roadmap-task-item">
          <div className="roadmap-task-row">
            <div>
              <button className="btn text" onClick={() => showTask(task)}>{task.title}<ChevronRight size={15} aria-hidden /></button>
              {tab !== 'By phase' && <p>{data.phases.find(item => item.number === task.phase)?.name}</p>}
            </div>
            <Tag text={taskStatus(task.status)} tone={taskTone(task.status)} />
          </div>
          {tab === 'Dependencies' && task.dependencies.length > 0 && <details className="roadmap-prerequisites">
            <summary>{task.blocked_by.length ? task.blocked_by.length + ' to complete first' : 'Prerequisites complete'} <span className="muted">· {task.dependencies.length} total</span></summary>
            <ul>{task.dependencies.map(id => {
              const prerequisite = tasksById.get(id)
              return prerequisite && <li key={id}>
                <button className="btn text" onClick={() => showTask(prerequisite)}>{prerequisite.title} <ArrowRight size={14} aria-hidden /></button>
                <span className="small muted">{taskStatus(prerequisite.status)}</span>
              </li>
            })}</ul>
          </details>}
        </li>
      )}</ul>
    </Panel>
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
      {saving && <LoadingState label="Updating the roadmap…" compact />}
      <button className="btn primary" disabled={saving || (waiting.status !== 'Awaiting evidence' && why.trim().length < 3)} onClick={() => void waitForEvidence()}>
        {waiting.status === 'Awaiting evidence' ? 'Resume task' : 'Save and continue with other tasks'}</button>
    </Modal>}
  </>
}

interface GuidedAction {
  label: string; page?: Page; upload?: string; task?: string
}
interface Answer {
  id: string; question: string; answer: string; sources: Evidence[]; task: string | null; actions?: GuidedAction[]
  proposals: string[]; provider: string; context?: string; stale: boolean; audit: string | null
}
const prompts = ['What should I fix next?', 'Why are my dilution counts flagged?', 'Can I finalize my results?', 'What is missing from my RRL?', 'What might panelists ask?']
const asksAboutScreen = (question: string) =>
  /\b(explain|what does|what is|how do i read|how to read|what am i looking at)\b/i.test(question) &&
  /\b(screen|page|chart|graph|plot|view)\b/i.test(question)
const asksForRevision = (question: string) =>
  /\b(rewrite|reword|revise|draft|suggest)\b.*\b(thesis|manuscript|paragraph|section|objective|sentence|wording)\b/i.test(question)

export function Ask({ state, files, open, go, upload, startJob, context = 'Ask KIESIS', embedded = false, onNavigate }:
  Screens & { context?: string; embedded?: boolean; onNavigate?: () => void }) {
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
  const [pageNumber, setPageNumber] = useState(1)
  const pageSize = embedded ? 3 : 5
  const ordered = [...(history.data || [])].reverse()
  const totalPages = Math.max(1, Math.ceil(ordered.length / pageSize))
  const currentPage = Math.min(pageNumber, totalPages)
  const startIndex = (currentPage - 1) * pageSize
  const visibleAnswers = ordered.slice(startIndex, startIndex + pageSize).reverse()
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      const answer = await post<Answer>('/assistant/ask', { question, provider, consent, attachment: attachment || null, context })
      queryClient.setQueryData<Answer[]>(['assistant-history'], previous => [...(previous || []), answer].slice(-100))
      setQuestion(''); setConsent(false); setPageNumber(1)
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  const suggestions = embedded
    ? [`Explain the ${context} screen`, 'What should I fix next?', 'Can I finalize my results?', 'What might panelists ask?']
    : prompts
  const screenGuide = !attachment && asksAboutScreen(question)
  const paginationBar = totalPages > 1 && <nav className="ask-pagination" aria-label="Conversation history pages">
    <span className="small muted">Page {currentPage} of {totalPages} · {ordered.length} messages</span>
    <div className="ask-page-controls">
      <button type="button" className="btn" disabled={currentPage >= totalPages} onClick={() => setPageNumber(currentPage + 1)}>
        <ChevronLeft size={15} aria-hidden /> Older
      </button>
      <div className="ask-page-numbers">
        {Array.from({ length: totalPages }, (_, index) => index + 1).map(num =>
          <button key={num} type="button" className={'btn ask-page-num' + (num === currentPage ? ' primary' : '')}
            aria-current={num === currentPage ? 'page' : undefined} onClick={() => setPageNumber(num)}>{num}</button>)}
      </div>
      <button type="button" className="btn" disabled={currentPage <= 1} onClick={() => setPageNumber(currentPage - 1)}>
        Newer <ChevronRight size={15} aria-hidden />
      </button>
    </div>
  </nav>
  return <div className={'ask-shell ask-chat-layout' + (embedded ? ' ask-embedded' : '')}>
    {!embedded && <header className="ask-chat-header">
      <div><h1>Ask KIESIS</h1><p className="small muted">Evidence-grounded research assistant for your thesis.</p></div>
      {ordered.length > 0 && <span className="ask-composer-badge"><Sparkles size={13} aria-hidden /> {ordered.length} {ordered.length === 1 ? 'message' : 'messages'}</span>}
    </header>}
    <div className="ask-thread stack">
      {history.isPending && <LoadingState label="Opening conversation history…" compact />}
      {history.isError && <Notice tone="danger">{history.error.message}</Notice>}
      {paginationBar}
      {!history.isPending && ordered.length === 0 && <div className="ask-empty">
        <span className="ask-empty-mark"><ScanLine size={24} aria-hidden /></span>
        <h2>How can KIESIS help with your thesis?</h2>
        <p className="small muted">Ask about flagged passages in eto muna.docx, lab plate records, statistical readiness, or defense prep.</p>
      </div>}
      {visibleAnswers.map(answer => <article key={answer.id} className="panel ask-turn stack">
        <div className="ask-user-row">
          <div className="ask-user-bubble"><h2 className="ask-user-text">{answer.question}</h2></div>
        </div>
        <div className="ask-assistant-row">
          <span className="ask-avatar" aria-hidden><ScanLine size={16} /></span>
          <div className="ask-assistant-body stack">
            <div className="actions ask-meta-tags">
              <Tag text={answer.provider === 'offline' ? 'Project evidence' : answer.provider === 'screen-guide' ? 'Built-in screen guide' : 'AI draft · check evidence'} />
              {answer.context && <Tag text={`Context: ${answer.context}`} />}
            </div>
            {!answer.context && <Notice tone="warn">This saved response predates screen context. Verify its claims against the sources or ask again for a fresh answer.</Notice>}
            {(answer.stale || answer.audit !== state.audit) && <Notice tone="warn">This answer used an earlier set of files or decisions.</Notice>}
            <p className="ask-answer-body">{answer.answer}</p>
            {answer.sources.length > 0 && <div className="assistant-sources-block stack">
              <p className="small muted"><strong>Referenced sources</strong> ({Math.min(answer.sources.length, 5)})</p>
              {answer.sources.slice(0, 5).map((item, index) => <div className="assistant-source" key={item.file + item.locator + index}>
                <p className="small muted"><span className="assistant-ref-num">[{index + 1}]</span> {item.title || item.label || 'Project source'}{item.section ? ` · ${item.section}` : ''}</p>
                {item.text && <blockquote className="notice small">{item.text}</blockquote>}
                <EvidenceLinks items={[item]} open={ref => { onNavigate?.(); open(ref) }} />
              </div>)}
            </div>}
            {(answer.task || (answer.actions && answer.actions.length > 0)) && <div className="assistant-guides">
              <p className="small muted"><strong>Guided next steps</strong></p>
              <div className="actions">
                {answer.task && <button type="button" className="btn primary" onClick={() => { onNavigate?.(); go(answer.task === 'statistics' ? 'Statistics' : 'Roadmap') }}>Open related work <ArrowRight size={14} aria-hidden /></button>}
                {(answer.actions || []).map((item, index) => <button type="button" className="btn" key={item.label + index} onClick={() => {
                  onNavigate?.()
                  if (item.upload) upload(item.upload)
                  else if (item.page) go(item.page)
                }}>{item.label} <ArrowRight size={14} aria-hidden /></button>)}
              </div>
            </div>}
            {asksForRevision(answer.question) && answer.proposals.map((text, index) => <div className="notice" key={index}><div className="stack"><p>{text}</p>
              <button className="btn" onClick={() => { setIssue(''); setProposal({ text, sources: answer.sources }) }}>Use as a draft revision</button></div></div>)}
          </div>
        </div>
      </article>)}
      {busy && <LoadingState label="Looking up evidence for your question…" compact />}
    </div>
    <div className="ask-composer-dock">
      <div className="ask-prompts" role="group" aria-label="Suggested questions">
        {suggestions.map(item => <button type="button" key={item} className="ask-prompt-chip" onClick={() => setQuestion(item)}>
          <CircleHelp size={13} aria-hidden /><span>{item}</span>
        </button>)}
      </div>
      <section className="panel ask-composer stack" aria-label={embedded ? `Ask about ${context}` : 'Ask a research question'}>
        <form onSubmit={submit} className="ask-form stack">
          <label className="field ask-input-field" data-tour-anchor={embedded ? undefined : 'ask-question'}>
            <span className="sr-only">Question</span>
            <textarea placeholder="Message KIESIS about eto muna.docx, lab records, statistics, or what to fix next… (Enter to send, Shift+Enter for new line)"
              value={question} onChange={event => setQuestion(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  if (!busy && question.trim().length >= 3 && !(['openai', 'gemini'].includes(provider) && !consent && !screenGuide)) {
                    event.currentTarget.form?.requestSubmit()
                  }
                }
              }} required autoFocus={embedded} />
          </label>
          {['openai', 'gemini'].includes(provider) && !screenGuide && <label className="small ask-consent">
            <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> Send the question and selected evidence excerpts to the chosen provider.
          </label>}
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="ask-controls">
            <div className="ask-selects">
              <label className="field">Answer mode<select value={provider} onChange={event => { setProvider(event.target.value); setConsent(false) }}>
                <option value="offline">Offline evidence and guidance</option><option value="ollama" disabled={!providers.data?.ollama}>Ollama local model</option>
                <option value="openai" disabled={!providers.data?.openai}>OpenAI-compatible</option><option value="gemini" disabled={!providers.data?.gemini}>Gemini</option>
              </select></label>
              <label className="field assistant-attachment">Reference an imported file<select value={attachment} onChange={event => setAttachment(event.target.value)}>
                <option value="">No attachment</option>{files.filter(file => file.extracted && (file.role !== 'dataset' || file.active)).map(file => <option key={file.id} value={file.id}>{file.name}</option>)}
              </select></label>
            </div>
            <div className="actions ask-submit-row">
              <button className="btn" type="button" onClick={() => upload('other evidence')}><Link2 size={15} /> Import supporting file</button>
              <button className="btn primary" disabled={busy || question.trim().length < 3 || ['openai', 'gemini'].includes(provider) && !consent && !screenGuide}>
                <Send size={15} />{busy ? 'Checking evidence…' : 'Ask KIESIS'}
              </button>
            </div>
          </div>
          {!attachment && <p className="small muted ask-hint">No file selected. You can still ask about this screen or project evidence; select an imported file to ask about its contents.</p>}
        </form>
      </section>
    </div>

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
  </div>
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
        <Ask {...screens} context={page} embedded onNavigate={() => setOpen(false)} />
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
