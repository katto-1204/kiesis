import { useEffect, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, Compass, MessageCircle } from 'lucide-react'
import { LoadingState, Modal } from './ui'
import type { Page } from './workspace'

export const TOUR_STEPS = [
  { page: 'Overview', anchor: 'overview-task', title: 'Find your next task',
    text: 'Start with the highlighted task on Overview. Continue task explains what needs checking. View evidence opens the source behind it.',
    beforeFiles: 'Use Get started to bring in your thesis files. Once KIESIS checks them, Overview highlights the first task to work on.' },
  { page: 'Roadmap', anchor: 'roadmap-path', title: 'Follow the path to defense',
    text: 'Select a step to see its tasks. If one step is waiting, Work you can do in parallel lists tasks you can start now.',
    beforeFiles: 'Once KIESIS checks your files, this screen shows your path to defense and tasks you can work on in parallel.' },
  { page: 'Manuscript', anchor: 'manuscript-tabs', title: 'Read the draft and findings',
    text: 'Read the draft in Document. Open Findings to see what to revise and follow a source link to the cited passage.',
    beforeFiles: 'After your manuscript is imported, you can read the draft and use Findings to locate passages that need revision.' },
  { page: 'Dataset', anchor: 'dataset-tabs', title: 'Trace a value to the workbook',
    text: 'Open Raw records to see the plate counts. Select a cell link to see that value highlighted in the original worksheet.',
    beforeFiles: 'After your workbook is imported, Dataset shows its plate records and links every reading to the original worksheet.' },
  { page: 'Statistics', anchor: 'statistics-readiness', title: 'Know when results are ready',
    text: 'Readiness shows which results are preliminary and what still needs approval. Paired comparisons explains the morning and afternoon results.',
    beforeFiles: 'After checks finish, Statistics explains the preliminary morning and afternoon comparisons and the approvals still needed.' },
  { page: 'Ask KIESIS', anchor: 'ask-question', title: 'Ask in your own words',
    text: 'Try “What should I fix next?” Ask KIESIS can point you to the relevant task and research evidence.',
    beforeFiles: 'You can ask how to get started. Import your files to get answers grounded in your thesis and its evidence.' },
] as const satisfies readonly { page: Page; anchor: string; title: string; text: string; beforeFiles: string }[]

export function HelpDialog({ page, ready, loading, onClose, onTour, onAsk }: {
  page: Page; ready: boolean; loading: boolean; onClose: () => void; onTour: () => void; onAsk: () => void
}) {
  const here = TOUR_STEPS.find(step => step.page === page)
  const played = localStorage.getItem('kiesis-tour-completed') === 'yes'
  return <Modal title="How can we help?" onClose={onClose} className="help-dialog">
    <div className="help-tip">
      <span className="eyebrow">{page}</span>
      {loading ? <LoadingState label="Loading tips for this screen…" compact /> :
        <p>{here ? (ready ? here.text : here.beforeFiles) : 'Open Files to see which workbook is used for analysis. Use Evidence to add lab records or supporting documents.'}</p>}
    </div>
    <div className="help-actions">
      <button type="button" className="help-option" onClick={onTour}>
        <span className="help-icon"><Compass size={20} aria-hidden /></span>
        <span><strong>{played ? 'Replay guided tour' : 'Start guided tour'}</strong><small>Six short steps through the workspace</small></span>
        <ArrowRight size={17} aria-hidden />
      </button>
      <button type="button" className="help-option" onClick={onAsk}>
        <span className="help-icon"><MessageCircle size={20} aria-hidden /></span>
        <span><strong>Ask KIESIS</strong><small>Get help with your research or next task</small></span>
        <ArrowRight size={17} aria-hidden />
      </button>
    </div>
  </Modal>
}

type Spotlight = { left: number; top: number; width: number; height: number }
type Placement = { spotlight: Spotlight; card: CSSProperties }

export function GuidedTour({ index, ready, loading, onStep, onExit }: {
  index: number; ready: boolean; loading: boolean; onStep: (step: number) => void; onExit: (completed: boolean) => void
}) {
  const step = TOUR_STEPS[index]
  const last = index === TOUR_STEPS.length - 1
  const [placement, setPlacement] = useState<Placement | null>(null)
  useEffect(() => {
    const selector = '[data-tour-anchor="' + step.anchor + '"]'
    const main = document.querySelector('main.page')
    const dialog = document.querySelector('.tour-dialog')
    let target: HTMLElement | null = null
    let frame = 0
    const resize = new ResizeObserver(schedule)
    if (dialog) resize.observe(dialog)

    function measure() {
      const next = main?.querySelector<HTMLElement>(selector) || main?.querySelector<HTMLElement>('h1')
      if (next && target !== next) {
        if (target) resize.unobserve(target)
        target = next
        resize.observe(target)
        const rect = target.getBoundingClientRect()
        const narrow = window.innerWidth < 700
        if (rect.top < 75 || rect.bottom > window.innerHeight - 95 || (narrow && rect.top > 140)) {
          window.scrollTo({
            top: window.scrollY + rect.top - (narrow ? 85 : 110),
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
          })
        }
      }
      const rect = next?.getBoundingClientRect()
      if (!rect || rect.bottom < 72 || rect.top > window.innerHeight - 24) {
        setPlacement(null)
        return
      }
      const vw = window.innerWidth, vh = window.innerHeight
      const left = Math.max(5, rect.left - 6), top = Math.max(71, rect.top - 6)
      const right = Math.min(vw - 5, rect.right + 6), bottom = Math.min(vh - 5, rect.bottom + 6)
      const spotlight = { left, top, width: right - left, height: bottom - top }
      if (spotlight.height <= 0 || spotlight.width <= 0) {
        setPlacement(null)
        return
      }
      const cardWidth = Math.min(390, vw - 24)
      const height = dialog?.getBoundingClientRect().height || 260
      const gap = 16
      const sideTop = Math.min(Math.max(top, gap), Math.max(gap, vh - height - gap))
      let card: CSSProperties = { bottom: 12, left: Math.max(12, right - cardWidth), top: 'auto', right: 'auto' }
      card.left = Math.min(Number(card.left), vw - cardWidth - 12)
      if (vw >= 700 && vw - right >= cardWidth + gap * 2) {
        card = { ...card, left: right + gap, top: sideTop, bottom: 'auto' }
      } else if (vw >= 700 && left >= cardWidth + gap * 2) {
        card = { ...card, left: left - cardWidth - gap, top: sideTop, bottom: 'auto' }
      } else if (vw >= 700 && vh - bottom >= height + gap * 2) {
        card = { ...card, top: bottom + gap, bottom: 'auto' }
      } else if (vw >= 700 && top >= height + gap * 2) {
        card = { ...card, top: top - height - gap, bottom: 'auto' }
      }
      setPlacement({ spotlight, card })
    }
    function schedule() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }
    const mutations = new MutationObserver(schedule)
    if (main) mutations.observe(main, { childList: true, subtree: true })
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, { passive: true })
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect(); mutations.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule)
    }
  }, [step.anchor])

  return <Modal title="Guided tour" onClose={() => onExit(false)}
    className={'tour-dialog' + (placement ? ' is-anchored' : '')} style={placement?.card}>
    {placement && <div className="tour-spotlight" aria-hidden style={placement.spotlight} />}
    <div className="tour-body">
      <div className="tour-progress" role="progressbar" aria-label="Guided tour progress" aria-valuemin={0}
        aria-valuemax={TOUR_STEPS.length} aria-valuenow={index + 1}>
        {TOUR_STEPS.map((entry, position) => <span key={entry.page} data-filled={position <= index} />)}
      </div>
      <div key={step.page} className="tour-step" aria-live="polite">
        <span className="small muted">Step {index + 1} of {TOUR_STEPS.length}</span>
        <h3>{step.title}</h3>
        {loading ? <LoadingState label="Finding this part of the workspace…" compact /> : <p>{ready ? step.text : step.beforeFiles}</p>}
      </div>
      <div className="tour-controls">
        <button className="btn text" onClick={() => onExit(false)}>Skip tour</button>
        <div className="actions">
          <button className="btn" disabled={index === 0} onClick={() => onStep(index - 1)}><ArrowLeft size={15} /> Back</button>
          <button className="btn primary" onClick={() => last ? onExit(true) : onStep(index + 1)}>
            {last ? 'Ask a question' : 'Next'}<ArrowRight size={15} />
          </button>
        </div>
      </div>
    </div>
  </Modal>
}
