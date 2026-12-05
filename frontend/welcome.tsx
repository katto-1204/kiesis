import { ArrowRight, BookOpen, ChartNoAxesCombined, Database, Network, ScanLine } from 'lucide-react'
import researchDeskSmall from './assets/research-desk-720.webp'
import researchDeskLarge from './assets/research-desk-1440.webp'

const steps = [
  { title: 'Review your manuscript', description: 'Find passages that need revision and open the evidence beside them.', route: 'manuscript', icon: BookOpen },
  { title: 'Check your dataset', description: 'Trace lab results back to the exact workbook cells.', route: 'dataset', icon: Database },
  { title: 'Understand your statistics', description: 'Follow each stall from morning to afternoon and see how precise the estimate is.', route: 'statistics', icon: ChartNoAxesCombined },
  { title: 'Plan your next step', description: 'See which tasks need evidence, which can start, and what comes before defense.', route: 'roadmap', icon: Network },
] as const

export function Welcome() {
  return <div className="welcome">
    <header className="welcome-header">
      <div className="welcome-brand"><span className="brand-mark"><ScanLine size={22} aria-hidden /></span>KIESIS</div>
      <a className="btn" href="#overview">Open workspace <ArrowRight size={16} aria-hidden /></a>
    </header>
    <main>
      <section className="welcome-intro" aria-labelledby="welcome-title">
        <div className="welcome-copy">
          <h1 id="welcome-title">Clarity in every step of research.</h1>
          <p>Review your manuscript, check the evidence behind your results, and see what to work on next.</p>
          <div className="actions">
            <a className="btn primary" href="#overview">Enter KIESIS <ArrowRight size={17} aria-hidden /></a>
            <a className="btn" href="#roadmap">View research roadmap</a>
          </div>
        </div>
        <img className="welcome-desk" src={researchDeskSmall} srcSet={researchDeskSmall + ' 720w, ' + researchDeskLarge + ' 1440w'}
          sizes="(max-width: 670px) calc(100vw - 2.5rem), 520px" width={1440} height={960}
          alt="Illustrated thesis desk with an open notebook, research papers, a magnifying glass, and a tablet." fetchPriority="high" />
      </section>
      <section className="welcome-destinations" aria-labelledby="welcome-destinations-title">
        <h2 id="welcome-destinations-title">From evidence to defense</h2>
        <ul>
          {steps.map(({ title, route, description, icon: Icon }) => <li key={route}>
            <a href={'#' + route}>
              <span className="welcome-step-icon"><Icon size={21} aria-hidden /></span>
              <span><strong>{title}</strong><small>{description}</small></span>
              <ArrowRight size={15} aria-hidden />
            </a>
          </li>)}
        </ul>
      </section>
    </main>
  </div>
}
