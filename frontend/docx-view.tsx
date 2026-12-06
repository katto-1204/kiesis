import { useEffect, useRef, useState } from 'react'
import { renderAsync } from 'docx-preview'
import type { DocumentSection, PassageAnnotation } from './api'
import { LoadingState, Notice } from './ui'

const NO_PASSAGE_ANNOTATIONS: PassageAnnotation[] = []

function normalizedText(value: string) {
  return value.normalize('NFKC').replace(/[\u00a0\u200b\ufffd]/g, ' ').replace(/\s+/g, ' ').trim()
}

function comparableText(value: string) {
  return normalizedText(value).replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function comparableCellText(value: string) {
  return comparableText(value).replace(/\s/g, '')
}

function tableMatches(table: HTMLTableElement, annotation: PassageAnnotation) {
  if (!annotation.rows?.length) return false
  const actualRows = Array.from(table.rows).map(row =>
    Array.from(row.cells).map(cell => comparableCellText(cell.textContent || '')).filter(Boolean))
  if (actualRows.length !== annotation.rows.length) return false
  return annotation.rows.every((row, index) => {
    const expectedCells = [...new Set(row.map(comparableCellText).filter(Boolean))]
    const actualCells = new Set(actualRows[index])
    return expectedCells.length > 0 && expectedCells.every(cell => actualCells.has(cell))
  })
}

function annotateDocument(container: HTMLElement, annotations: PassageAnnotation[], sections: DocumentSection[], focusLocator?: string) {
  const paragraphs = Array.from(container.querySelectorAll('p')).filter(paragraph =>
    !paragraph.closest('table, header, footer, .headerWrapper, .footerWrapper'))
  const tables = Array.from(container.querySelectorAll('table')).filter(table =>
    !table.closest('header, footer, .headerWrapper, .footerWrapper'))
  const headingTargets = new Map<string, HTMLElement>()
  const uniqueSections = sections.filter((section, index) =>
    sections.findIndex(candidate => candidate.title === section.title) === index)
  let headingCursor = 0
  for (const section of uniqueSections) {
    const headingIndex = paragraphs.findIndex((paragraph, index) =>
      index >= headingCursor && comparableText(paragraph.textContent || '') === comparableText(section.title))
    if (headingIndex >= 0) {
      headingTargets.set(section.title, paragraphs[headingIndex])
      headingCursor = headingIndex + 1
    }
  }
  const groups = new Map<string, PassageAnnotation[]>()
  for (const annotation of annotations.filter(item => /^(p|t):/.test(item.locator))) {
    groups.set(annotation.locator, [...(groups.get(annotation.locator) || []), annotation])
  }
  const unmatched = new Set(groups.keys())
  const annotationTargets = new Map<string, HTMLElement>()
  let focusTitle = ''
  let cursor = 0
  const severityRank: Record<string, number> = { critical: 0, major: 1, warning: 2 }
  for (const [locator, group] of groups) {
    let targets: HTMLElement[] = []
    if (locator.startsWith('p:')) {
      const text = comparableText(group[0].text)
      for (let start = cursor; start < paragraphs.length; start += 1) {
        let combined = ''
        for (let end = start; end < Math.min(paragraphs.length, start + 8); end += 1) {
          const part = comparableText(paragraphs[end].textContent || '')
          if (!part) break
          combined = combined ? `${combined} ${part}` : part
          if (combined === text) {
            targets = paragraphs.slice(start, end + 1)
            cursor = end + 1
            break
          }
          if (!text.startsWith(combined)) break
        }
        if (targets.length) break
      }
    } else {
      const index = Number(locator.slice(2)) - 1
      const table = tables[index]
      if (table && tableMatches(table, group[0])) targets = [table]
    }
    if (!targets.length) continue
    unmatched.delete(locator)
    const topSeverity = [...group].sort((a, b) => (severityRank[a.severity.toLowerCase()] ?? 3) - (severityRank[b.severity.toLowerCase()] ?? 3))[0]?.severity.toLowerCase() || 'warning'
    const isFocused = !!focusLocator && locator === focusLocator
    for (const target of targets) {
      target.classList.add(locator.startsWith('p:') ? 'kiesis-annotated-paragraph' : 'kiesis-annotated-table')
      target.setAttribute('data-kiesis-highlight', 'true')
      target.setAttribute('data-kiesis-locator', locator)
      target.setAttribute('data-severity', topSeverity)
      if (isFocused) target.setAttribute('data-kiesis-focus', 'true')
    }
    const target = targets[0]
    if (isFocused) {
      target.id = 'kiesis-focus-target'
      focusTitle = group[0].title
    }
    const labelCase = (value: string) => value ? value[0].toUpperCase() + value.slice(1).toLowerCase() : ''
    const labelBar = container.ownerDocument.createElement('div')
    labelBar.className = 'kiesis-bbox-label'
    labelBar.setAttribute('data-severity', topSeverity)
    if (isFocused) labelBar.setAttribute('data-kiesis-focus', 'true')
    labelBar.textContent = `${labelCase(topSeverity)} · ${group[0].title}`
    target.before(labelBar)
    const noteTarget = targets[targets.length - 1]
    for (const annotation of group) {
      if (!annotationTargets.has(annotation.section)) annotationTargets.set(annotation.section, target)
      const note = container.ownerDocument.createElement('aside')
      note.className = 'kiesis-review-note'
      note.setAttribute('role', 'note')
      note.setAttribute('data-kiesis-annotation', annotation.title)
      note.setAttribute('data-kiesis-section', annotation.section)
      note.setAttribute('data-severity', annotation.severity.toLowerCase())
      if (isFocused) note.setAttribute('data-kiesis-focus', 'true')
      const head = container.ownerDocument.createElement('div')
      head.className = 'kiesis-note-head'
      const badge = container.ownerDocument.createElement('span')
      badge.className = 'kiesis-note-badge'
      badge.textContent = labelCase(annotation.severity)
      const heading = container.ownerDocument.createElement('strong')
      heading.textContent = annotation.title
      head.append(badge, heading)
      note.append(head)
      if (annotation.reason) {
        const why = container.ownerDocument.createElement('p')
        const whyLabel = container.ownerDocument.createElement('strong')
        whyLabel.textContent = 'Issue: '
        why.append(whyLabel, container.ownerDocument.createTextNode(annotation.reason))
        note.append(why)
      }
      const action = container.ownerDocument.createElement('p')
      const recLabel = container.ownerDocument.createElement('strong')
      recLabel.textContent = 'Recommendation: '
      action.append(recLabel, container.ownerDocument.createTextNode(annotation.action))
      note.append(action)
      noteTarget.after(note)
    }
  }
  const counts = new Map<string, number>()
  for (const annotation of annotations) counts.set(annotation.section, (counts.get(annotation.section) || 0) + 1)
  const sectionEntries = uniqueSections.map(section => ({
    title: section.title, count: counts.get(section.title) || 0,
    target: headingTargets.get(section.title) || annotationTargets.get(section.title),
  }))
  for (const [title, count] of counts) {
    if (sections.some(section => section.title === title)) continue
    sectionEntries.push({ title, count, target: annotationTargets.get(title) })
  }
  const navigableSections = sectionEntries.filter((section): section is typeof section & { target: HTMLElement } => !!section.target)
  navigableSections.forEach((section, index) => {
    if (!section.target.id) section.target.id = `kiesis-section-${index + 1}`
    section.target.setAttribute('data-kiesis-section-target', 'true')
  })
  return { unmatched: [...unmatched], sections: navigableSections, focusTitle }
}

export default function DocxView({ url, annotations, sections = [], focusLocator }: {
  url: string; annotations?: PassageAnnotation[]; sections?: DocumentSection[]; focusLocator?: string
}) {
  const reviewMarks = annotations || NO_PASSAGE_ANNOTATIONS
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [pages, setPages] = useState('')
  const [failed, setFailed] = useState(false)
  const [unmatched, setUnmatched] = useState<string[]>([])
  useEffect(() => {
    const controller = new AbortController()
    setPages(''); setFailed(false); setUnmatched([])
    async function load() {
      const response = await fetch(url, { signal: controller.signal })
      if (!response.ok) throw Error('Document unavailable')
      const file = await response.blob()
      if (controller.signal.aborted) return
      const container = document.implementation.createHTMLDocument('').createElement('div')
      await renderAsync(file, container, undefined, {
        className: 'kiesis-docx', useBase64URL: true, renderAltChunks: false,
        renderChanges: false, ignoreLastRenderedPageBreak: false,
      })
      const annotated = annotateDocument(container, reviewMarks, sections, focusLocator)
      for (const link of container.querySelectorAll('a[href]')) {
        if (!link.getAttribute('href')?.startsWith('#')) link.removeAttribute('href')
      }
      if (controller.signal.aborted) return
      setUnmatched(annotated.unmatched)
      const frameDocument = container.ownerDocument
      frameDocument.documentElement.lang = 'en'
      const charset = frameDocument.createElement('meta')
      charset.setAttribute('charset', 'utf-8')
      const policy = frameDocument.createElement('meta')
      policy.httpEquiv = 'Content-Security-Policy'
      policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"
      const viewport = frameDocument.createElement('meta')
      viewport.name = 'viewport'
      viewport.content = 'width=device-width, initial-scale=1'
      const base = frameDocument.createElement('base')
      base.href = 'about:srcdoc'
      const style = frameDocument.createElement('style')
      style.textContent = `
        html,body{margin:0;background:#e8ece9;color:#202522}
        .kiesis-document-layout{display:grid;grid-template-columns:minmax(145px,190px) minmax(0,1fr);align-items:start;gap:12px;padding:12px}
        .kiesis-document-layout:not(.kiesis-document-layout--annotated){grid-template-columns:minmax(0,1fr)}
        .kiesis-section-nav{position:sticky;top:12px;max-height:calc(100vh - 24px);overflow:auto;box-sizing:border-box;padding:10px;border:1px solid #d5dcd7;border-radius:6px;background:#fff;font:12px/1.4 Lexend,system-ui,sans-serif}
        .kiesis-section-nav h2{margin:0 0 8px;font-size:13px;color:#202522}
        .kiesis-section-nav ul{display:grid;gap:3px;list-style:none;padding:0;margin:0}
        .kiesis-section-nav a{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:5px 6px;border-radius:4px;color:#202522;text-decoration:none}
        .kiesis-section-nav a:hover,.kiesis-section-nav a:focus-visible{background:#edf3ef;outline:2px solid #356b52;outline-offset:1px}
        .kiesis-section-name{min-width:0;overflow-wrap:anywhere}
        .kiesis-section-count{flex:0 0 auto;min-width:1.5em;padding:1px 5px;border-radius:10px;background:#e7eee9;color:#244b39;text-align:center;font-size:11px;font-weight:600}
        .kiesis-document-pages{min-width:0}
        body .kiesis-docx-wrapper{padding:16px 12px;background:#e8ece9;display:block}
        body .kiesis-docx-wrapper>section{box-sizing:border-box;max-width:100%;margin:0 auto 12px;padding-inline:min(10vw,72pt)!important}
        body .kiesis-docx img,body .kiesis-docx table{max-width:100%}
        body .kiesis-bbox-label{display:inline-block;margin:10px 0 0;padding:2px 8px;border:1px solid #dfd3aa;border-bottom:0;border-radius:5px 5px 0 0;background:#f7f2df;color:#6e5614;font-family:Lexend,system-ui,-apple-system,"Segoe UI",sans-serif!important;font-size:10.5px!important;font-weight:600!important;line-height:1.45!important;letter-spacing:0!important}
        body .kiesis-bbox-label[data-severity="critical"]{background:#fbecec;border-color:#e5c3c1;color:#8f312e}
        body .kiesis-bbox-label[data-severity="major"]{background:#fcf1e3;border-color:#e5cba8;color:#874e15}
        body .kiesis-docx p.kiesis-annotated-paragraph{margin-top:0!important;background:#fdf8e6!important;border:1.5px solid #d4bd74!important;border-radius:0 5px 5px 5px;padding:6px 8px!important}
        body .kiesis-docx p.kiesis-annotated-paragraph[data-severity="critical"]{background:#fdf2f2!important;border-color:#d89c9a!important}
        body .kiesis-docx p.kiesis-annotated-paragraph[data-severity="major"]{background:#fef6eb!important;border-color:#dbb27d!important}
        body .kiesis-docx table.kiesis-annotated-table{margin-top:0!important;border:1.5px solid #d4bd74!important;background:#fdf8e6}
        body .kiesis-docx table.kiesis-annotated-table[data-severity="critical"]{border-color:#d89c9a!important;background:#fdf2f2}
        body .kiesis-docx table.kiesis-annotated-table tr{background:#fdf8e6!important}
        body .kiesis-docx [data-kiesis-focus="true"]{box-shadow:0 0 0 3px rgba(53,107,82,.22)}
        body .kiesis-review-note,body .kiesis-review-note *{font-family:Lexend,system-ui,-apple-system,"Segoe UI",sans-serif!important}
        body .kiesis-review-note{box-sizing:border-box;display:grid;gap:4px;margin:6px 0 12px;padding:8px 11px;border:1px solid #e2d9bd;border-left:3px solid #bfa455;border-radius:6px;background:#fcfaf2;color:#2a312d;font-size:11.5px!important;line-height:1.48!important;break-inside:avoid}
        body .kiesis-review-note[data-severity="critical"]{border-color:#ebd2d0;border-left-color:#c26a67;background:#fefafa}
        body .kiesis-review-note[data-severity="major"]{border-color:#ead6bc;border-left-color:#c98a47;background:#fffbf5}
        body .kiesis-note-head{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
        body .kiesis-note-head strong{font-size:11.5px!important;font-weight:600!important;color:#1c2420}
        body .kiesis-note-badge{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;font-size:10px!important;font-weight:600!important;line-height:1.45!important;letter-spacing:0!important;background:#f2ead0;color:#6e5614;border:1px solid #dfd3aa}
        body .kiesis-review-note[data-severity="critical"] .kiesis-note-badge{background:#fbecec;color:#8f312e;border-color:#e5c3c1}
        body .kiesis-review-note[data-severity="major"] .kiesis-note-badge{background:#fcf1e3;color:#874e15;border-color:#e5cba8}
        body .kiesis-focus-jump{display:block;margin-bottom:10px;padding:6px 9px;border-radius:6px;background:#356b52;color:#fff;font-family:Lexend,system-ui,-apple-system,"Segoe UI",sans-serif!important;font-size:11.5px!important;font-weight:500!important;text-decoration:none;text-align:center}
        body .kiesis-focus-jump:hover{background:#285440}
        body .kiesis-review-note p{margin:0;font-size:11px!important;color:#45504a}
        body .kiesis-review-note p strong{font-size:11px!important;font-weight:600!important;color:#1c2420}
        @media (max-width:720px){
          .kiesis-document-layout{grid-template-columns:minmax(0,1fr);gap:8px;padding:6px}
          .kiesis-section-nav{position:static;max-height:none;padding:8px}
          .kiesis-section-nav ul{display:flex;overflow-x:auto;gap:4px}
          .kiesis-section-nav li{flex:0 0 auto;max-width:75%}
          body .kiesis-docx-wrapper{padding:6px}
          body .kiesis-docx-wrapper>section{padding:20px!important;min-height:0!important}
        }`
      frameDocument.head.replaceChildren(charset, policy, viewport, base, style)
      const layout = frameDocument.createElement('div')
      layout.className = annotated.sections.length
        ? 'kiesis-document-layout kiesis-document-layout--annotated' : 'kiesis-document-layout'
      if (annotated.sections.length) {
        const nav = frameDocument.createElement('nav')
        nav.className = 'kiesis-section-nav'
        nav.setAttribute('aria-label', 'Manuscript sections')
        if (annotated.focusTitle) {
          const jump = frameDocument.createElement('a')
          jump.className = 'kiesis-focus-jump'
          jump.href = '#kiesis-focus-target'
          jump.textContent = 'Jump to cited box: ' + annotated.focusTitle
          nav.append(jump)
        }
        const title = frameDocument.createElement('h2')
        title.textContent = 'Sections'
        const list = frameDocument.createElement('ul')
        for (const [index, section] of annotated.sections.entries()) {
          const item = frameDocument.createElement('li')
          const link = frameDocument.createElement('a')
          link.href = `#${section.target.id || `kiesis-section-${index + 1}`}`
          link.setAttribute('data-kiesis-section-link', 'true')
          const name = frameDocument.createElement('span')
          name.className = 'kiesis-section-name'
          name.textContent = section.title
          const count = frameDocument.createElement('span')
          count.className = 'kiesis-section-count'
          count.setAttribute('data-kiesis-annotation-count', 'true')
          count.textContent = String(section.count)
          link.append(name, count)
          item.append(link)
          list.append(item)
        }
        nav.append(title, list)
        layout.append(nav)
      }
      const pages = frameDocument.createElement('main')
      pages.className = 'kiesis-document-pages'
      pages.appendChild(container)
      layout.append(pages)
      frameDocument.body.append(layout)
      setPages('<!doctype html>' + frameDocument.documentElement.outerHTML)
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [url, reviewMarks, sections, focusLocator])
  if (failed) return <Notice tone="warn">Word preview is unavailable. Use Find text or download the original to read it.</Notice>
  return <div className="stack">
    {unmatched.length > 0 && <Notice tone="warn">{unmatched.length} annotation{unmatched.length === 1 ? '' : 's'} could not be matched exactly ({unmatched.join(', ')}). Review them in the Annotations tab; the original document is unchanged.</Notice>}
    {pages ? <iframe ref={iframeRef} title="Word document preview" className="word-preview" sandbox="allow-same-origin" srcDoc={pages}
      onLoad={() => {
        if (!focusLocator) return
        const target = iframeRef.current?.contentDocument?.getElementById('kiesis-focus-target')
        target?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior })
      }} />
      : <LoadingState label="Rendering the Word pages…" compact />}
  </div>
}
