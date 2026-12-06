import { ArrowRight, BookOpen, ChartNoAxesCombined, Database, Network, ScanLine } from 'lucide-react'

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
        <div className="welcome-illustration">
          <h2>From evidence to defense</h2>
          <ol>
            {steps.map(({ title, route, description, icon: Icon }) => <li key={route}>
              <a href={'#' + route}>
                <span className="welcome-step-icon"><Icon size={21} aria-hidden /></span>
                <span><strong>{title}</strong><small>{description}</small></span>
                <ArrowRight size={15} aria-hidden />
              </a>
            </li>)}
          </ol>
        </div>
      </section>
    </main>
  </div>
}
