import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, BookOpen, ChartNoAxesCombined, ChevronRight, CircleHelp, Database, FolderOpen, House, Menu,
  MessageCircle, Moon, Network, PanelLeftClose, PanelLeftOpen, ScanLine, Search, Sun, Upload, X } from 'lucide-react'
import { api, post, type AuditJob, type Evidence, type ResearchProfile, type SourceFile, type State } from './api'
import { EvidenceDialog, EvidenceLinks, Heading, LoadingState, Modal, Notice, Panel, Tag } from './ui'
import type { Snapshot } from './domain'
import { buildPreviewAnnotations, Dataset, Manuscript, Overview } from './research'
import { Statistics } from './statistics'
import { Ask, AssistantLauncher, Roadmap } from './guidance'
import { Workspace } from './management'
import { GuidedTour, HelpDialog, TOUR_STEPS } from './help'

export const nav = [
  ['Overview', House], ['Roadmap', Network], ['Manuscript', BookOpen], ['Dataset', Database],
  ['Statistics', ChartNoAxesCombined], ['Ask KIESIS', MessageCircle], ['Workspace', FolderOpen],
] as const
export type Page = (typeof nav)[number][0]
export type StartUpload = (role?: string) => void
export type StartJob = (job: string) => void

function pageFromHash(): Page {
  return nav.find(([item]) => item.toLowerCase().replace(' ', '-') === location.hash.slice(1))?.[0] || 'Overview'
}

function UploadDialog({ profile, preset, onClose, startJob }: { profile: ResearchProfile; preset: string; onClose: () => void; startJob: StartJob }) {
  const [selected, setSelected] = useState<File[]>([])
  const [role, setRole] = useState(preset)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function load(seed = false) {
    setError(''); setBusy(true)
    try {
      const body = new FormData()
      selected.forEach(file => body.append('uploads', file))
      body.append('role', role)
      const result = await post<{ job: string }>(seed ? '/files/seed' : '/files/upload', seed ? undefined : body)
      startJob(result.job)
      onClose()
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return <Modal title="Import research materials" onClose={onClose}>
    <form className="stack" onSubmit={event => { event.preventDefault(); void load() }}>
      {preset === 'dataset' && <p className="small muted">A new workbook is saved to Workspace. To switch, open Workspace → Files and select Use for analysis.</p>}
      <div className="drop stack" onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); setSelected(Array.from(event.dataTransfer.files)) }}>
        <label className="field">Choose files or drag them here
          <input type="file" multiple accept=".docx,.pdf,.xlsx,.txt,.png,.jpeg,.jpg,.webp"
            onChange={event => setSelected(Array.from(event.currentTarget.files || []))} />
        </label>
        {selected.length > 0 && <p className="small">{selected.map(file => file.name).join(' · ')}</p>}
      </div>
      <label className="field">Source role<select value={role} onChange={event => setRole(event.target.value)}>
        <option value="">Identify automatically</option>{profile.roles.map(value => <option key={value}>{value}</option>)}
      </select></label>
      {error && <Notice tone="danger">{error}</Notice>}
      {busy && <LoadingState label="Saving research files…" detail="The checks will start once your files are saved." />}
      <div className="actions">
        <button type="submit" className="btn primary" disabled={busy || !selected.length}><Upload size={16} />{busy ? 'Importing…' : 'Import and audit'}</button>
        {profile.seed_available && !preset && <button type="button" className="btn" disabled={busy} onClick={() => void load(true)}>Import thesis files and selected workbook</button>}
      </div>
      {profile.seed_available && !preset && <p className="small muted">{profile.starter_dataset} is the workbook included with this import.</p>}
    </form>
  </Modal>
}

function SearchDialog({ close, open }: { close: () => void; open: (item: Evidence) => void }) {
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const results = useQuery({ queryKey: ['search', query], queryFn: () => api<Evidence[]>('/search?q=' + encodeURIComponent(query)), enabled: !!query })
  return <Modal title="Search research sources" onClose={close}>
    <form className="actions" onSubmit={event => { event.preventDefault(); setQuery(draft.trim()) }}>
      <input type="search" aria-label="Search phrase" placeholder="Try “paired samples”" value={draft} onChange={event => setDraft(event.target.value)} autoFocus />
      <button className="btn primary" disabled={!draft.trim() || results.isFetching}>Search</button>
    </form>
    {query && results.isFetching && <LoadingState label="Searching your research files…" compact />}
    {results.isError && <Notice tone="danger">{results.error.message}</Notice>}
    {results.data?.length === 0 && <p className="muted">No matching evidence.</p>}
    {results.data?.map((item, index) => <div className="row" key={item.file + index}><div>
      <strong>{item.title}</strong><p>{item.text}</p><EvidenceLinks items={[item]} open={source => { close(); open(source) }} /></div></div>)}
  </Modal>
}

export function FileList({ files, open, startJob }: { files: SourceFile[]; open: (item: Evidence) => void; startJob: StartJob }) {
  const [error, setError] = useState('')
  async function change(file: SourceFile) {
    try {
      setError('')
      const result = await post<{ job: string }>('/files/' + file.id + '/active', { active: !file.active })
      startJob(result.job)
    } catch (failure) { setError((failure as Error).message) }
  }
  return <div className="stack">
    {error && <Notice tone="danger">{error}</Notice>}
    {files.length === 0 && <p className="muted">Uploaded files will appear here.</p>}
    <ul className="rows">{[...files].sort((first, second) => second.active - first.active).map(file => <li className="row" key={file.id}>
      <div><strong>{file.name}</strong><p>{file.role === 'dataset' ? (file.active ? 'Workbook used for analysis' : 'Saved workbook · Inactive')
        : file.role + ' · ' + (file.active ? 'Current' : 'Archived')}{file.error ? ' · ' + file.error : ''}</p></div>
      <div className="actions"><button className="btn" onClick={() => open({ file: file.id, locator: '' })}>Open source</button>
        <button className="btn text" onClick={() => void change(file)}>{file.active ? 'Archive' : file.role === 'dataset' ? 'Use for analysis' : 'Make current'}</button></div>
    </li>)}</ul>
  </div>
}

function Introduction({ profile, upload, hasFiles }: { profile: ResearchProfile; upload: StartUpload; hasFiles: boolean }) {
  const [step, setStep] = useState(0)
  return <>
    <Heading title="Your thesis workspace">Review your manuscript, verify research data, and see which task to work on next.</Heading>
    <Panel className="next">
      <h2>{step === 0 && !hasFiles ? 'Clarity in every step of research.' : profile.title}</h2>
      {step === 0 && !hasFiles ? <button className="btn primary self-start" onClick={() => setStep(1)}>Get started <ArrowRight size={16} /></button> : <>
        <p>{profile.researcher} · {profile.institution}</p>
        <ol className="list-decimal pl-6 small">{profile.objectives.map(item => <li key={item}>{item}</li>)}</ol>
        <div><button className="btn primary" onClick={() => upload()}><Upload size={16} /> Import research materials</button></div>
      </>}
    </Panel>
  </>
}

export function App() {
  const queryClient = useQueryClient()
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api<ResearchProfile>('/profile') })
  const files = useQuery({ queryKey: ['files'], queryFn: () => api<SourceFile[]>('/files') })
  const state = useQuery({ queryKey: ['state'], queryFn: () => api<State<Snapshot>>('/state') })
  const [page, setPage] = useState<Page>(pageFromHash)
  const [drawer, setDrawer] = useState(false)
  const [compact, setCompact] = useState(false)
  const [dark, setDark] = useState(() => localStorage.getItem('kiesis-theme') === 'dark')
  const [uploadRole, setUploadRole] = useState<string | null>(null)
  const [evidence, setEvidence] = useState<Evidence | null>(null)
  const [search, setSearch] = useState(false)
  const [help, setHelp] = useState(false)
  const [tour, setTour] = useState<{ index: number; from: Page } | null>(null)
  const helpButton = useRef<HTMLButtonElement>(null)
  const [tracked, setTracked] = useState<string>()
  const [progress, setProgress] = useState<AuditJob | null>(null)
  const [error, setError] = useState('')
  const upload: StartUpload = (role = '') => setUploadRole(role)
  const go = (target: Page, replace = false) => {
    const hash = '#' + target.toLowerCase().replace(' ', '-')
    if (replace) history.replaceState(null, '', hash)
    else location.hash = hash
    setPage(target); setDrawer(false); window.scrollTo(0, 0)
  }
  function startTour() {
    setHelp(false)
    setTour({ index: 0, from: page })
    go(TOUR_STEPS[0].page, true)
  }
  function focusQuestion() {
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLTextAreaElement>('[data-tour-anchor="ask-question"] textarea')
      if (field) field.focus()
      else helpButton.current?.focus()
    })
  }
  function askForHelp() {
    setHelp(false)
    go('Ask KIESIS')
    focusQuestion()
  }
  function closeTour(completed: boolean) {
    setTour(null)
    if (completed) {
      localStorage.setItem('kiesis-tour-completed', 'yes')
      focusQuestion()
    } else {
      if (tour) go(tour.from, true)
      requestAnimationFrame(() => helpButton.current?.focus())
    }
  }
  const startJob: StartJob = id => {
    setTracked(id)
    setProgress(null)
    void queryClient.invalidateQueries({ queryKey: ['state'] })
    void queryClient.invalidateQueries({ queryKey: ['files'] })
  }
  useEffect(() => {
    const sync = () => setPage(pageFromHash())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('kiesis-theme', dark ? 'dark' : 'light')
  }, [dark])
  const current = state.data?.job
  const running = current && ['running', 'queued'].includes(current.status) ? current.id : undefined
  useEffect(() => {
    const id = tracked || running
    if (!id) return
    const stream = new EventSource('/api/audits/' + id + '/progress')
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['state'] })
      void queryClient.invalidateQueries({ queryKey: ['files'] })
      void queryClient.invalidateQueries({ queryKey: ['file'] })
    }
    stream.onmessage = event => {
      const payload: AuditJob = JSON.parse(event.data)
      setProgress({ ...payload, id })
      if (['complete', 'failed', 'superseded'].includes(payload.status)) {
        stream.close(); setTracked(undefined); refresh()
      }
    }
    stream.onerror = () => refresh()
    return () => stream.close()
  }, [tracked, running, queryClient])
  async function rerun(event: FormEvent) {
    event.preventDefault(); setError('')
    try { startJob((await post<{ job: string }>('/audits/run')).job) }
    catch (failure) { setError((failure as Error).message) }
  }
  const job = progress?.id === (tracked || current?.id) ? progress : current
  const checking = job && ['queued', 'running'].includes(job.status)
  const starting = !!tracked && job?.id !== tracked
  const list = files.data || []
  const researcher = profile.data
  const booting = profile.isPending || state.isPending || files.isPending
  const props = researcher && state.data && files.data ? { profile: researcher, state: state.data, files: list, open: setEvidence, startJob, upload, go } : null
  return <div className={'layout ' + (compact && !drawer ? 'compact' : '')}>
    {drawer && <div className="overlay mobile-only" onClick={() => setDrawer(false)} />}
    <aside className={'sidebar ' + (drawer ? 'mobile-open' : '')}>
      <div className="brand"><a href="#welcome" className="brand-home" aria-label="KIESIS welcome page"><span className="brand-mark"><ScanLine size={23} /></span><span>KIESIS</span></a>
        {drawer && <button className="mobile-only ml-auto" aria-label="Close navigation" onClick={() => setDrawer(false)}><X size={20} /></button>}</div>
      <div className="sidebar-profile">{researcher?.researcher || 'Thesis workspace'}<span>College of Veterinary Medicine</span></div>
      <nav className="nav" aria-label="Main navigation">{nav.map(([name, Icon]) =>
        <button key={name} aria-label={name} title={name} aria-current={page === name ? 'page' : undefined} onClick={() => go(name)}><Icon size={19} /><span>{name}</span></button>)}</nav>
      <div className="sidebar-bottom">
        <button onClick={() => setDark(!dark)} aria-label={dark ? 'Light mode' : 'Dark mode'}>{dark ? <Sun size={18} /> : <Moon size={18} />}<span>{dark ? 'Light mode' : 'Dark mode'}</span></button>
        <button className="desktop-only" onClick={() => setCompact(!compact)} aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'}>
          {compact ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}<span>Collapse sidebar</span></button>
      </div>
    </aside>
    <div className="main-shell">
      <header className="topbar">
        <div className="crumb"><button className="btn icon mobile-only" aria-label="Open navigation" onClick={() => setDrawer(true)}><Menu size={18} /></button>
          <span className="desktop-only">Thesis</span><ChevronRight className="desktop-only" size={14} /><strong>{page}</strong></div>
        <div className="toolbar">
          {job && <span className="desktop-only"><Tag text={job.status === 'complete' ? 'Checks complete' : job.stage} /></span>}
          <button type="button" ref={helpButton} className="btn help-trigger" aria-label="Help" title="Help and guided tour" onClick={() => setHelp(true)}>
            <CircleHelp size={17} aria-hidden /><span className="desktop-only">Help</span>
          </button>
          <button className="btn icon" aria-label="Search research sources" onClick={() => setSearch(true)}><Search size={17} /></button>
          <button className="btn primary" onClick={() => upload()} disabled={!researcher}><Upload size={16} /> Upload</button>
        </div>
      </header>
      <main className="page">
        {(state.isError || profile.isError || files.isError || error) && <Notice tone="danger">{error || state.error?.message || profile.error?.message || files.error?.message}</Notice>}
        {booting && <LoadingState label="Opening your research workspace…" />}
        {(checking || starting) && <LoadingState label={checking ? job.stage : 'Starting checks…'}
          detail="Your results update here when the checks finish." />}
        {job?.status === 'failed' && <Notice tone="danger">{job.error}<form onSubmit={rerun}><button className="btn">Retry audit</button></form></Notice>}
        {state.data?.stale && <Notice tone="warn">Files or decisions changed. The results below are from the previous check.</Notice>}
        {props && !state.data?.audit && page === 'Overview' && <Introduction profile={props.profile} upload={upload} hasFiles={list.length > 0} />}
        {props && state.data?.audit && page === 'Overview' && <Overview {...props} />}
        {props && state.data?.audit && page === 'Manuscript' && <Manuscript {...props} />}
        {props && state.data?.audit && page === 'Dataset' && <Dataset {...props} />}
        {props && page === 'Statistics' && <Statistics {...props} />}
        {props && page === 'Roadmap' && <Roadmap {...props} />}
        {props && page === 'Ask KIESIS' && <Ask {...props} />}
        {props && !state.data?.audit && ['Manuscript', 'Dataset'].includes(page) && <Heading title={page}>Import research sources to open this workspace.</Heading>}
        {props && page === 'Workspace' && <Workspace {...props} />}
      </main>
    </div>
    {researcher && uploadRole !== null && <UploadDialog profile={researcher} preset={uploadRole} onClose={() => setUploadRole(null)} startJob={startJob} />}
    {search && <SearchDialog close={() => setSearch(false)} open={setEvidence} />}
    {evidence && <EvidenceDialog item={evidence} onClose={() => setEvidence(null)}
      annotationsFor={file => file.id === state.data?.snapshot.manuscript ? buildPreviewAnnotations(file, state.data?.snapshot) : []}
      onOpenManuscript={() => go('Manuscript')} />}
    {help && <HelpDialog page={page} ready={!!state.data?.audit} loading={booting} onClose={() => setHelp(false)} onTour={startTour} onAsk={askForHelp} />}
    {tour && <GuidedTour index={tour.index} ready={!!state.data?.audit} loading={booting} onExit={closeTour} onStep={index => {
      setTour({ ...tour, index }); go(TOUR_STEPS[index].page, true)
    }} />}
    {props && page !== 'Ask KIESIS' && <AssistantLauncher {...props} page={page} />}
  </div>
}
