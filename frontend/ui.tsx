import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Circle, Clock, Download, ExternalLink, LoaderCircle, X } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type VisibilityState } from '@tanstack/react-table'
import { api, type Evidence, type ExtractedSource, type PassageAnnotation } from './api'
import WorksheetView from './worksheet-view'

export type OpenEvidence = (item: Evidence) => void

export function Panel({ title, children, className = '', tour }: { title?: string; children: ReactNode; className?: string; tour?: string }) {
  return <section className={'panel ' + className} data-tour-anchor={tour}>{title && <header className="panel-head"><h2>{title}</h2></header>}{children}</section>
}

export function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="page-head"><h1>{title}</h1>{children && <p>{children}</p>}</header>
}

export function Tag({ text, tone }: { text: string; tone?: string }) {
  const style = tone || (/verified|complete|approved|resolved/i.test(text) ? 'good'
    : /critical|failed/i.test(text) ? 'danger' : /pending|review|provisional|stale|warning/i.test(text) ? 'warn' : 'info')
  const Icon = style === 'good' ? Check : style === 'danger' ? AlertTriangle : style === 'warn' ? Clock : Circle
  return <span className="tag" data-tone={style}><Icon size={12} aria-hidden />{text}</span>
}

export function Notice({ children, tone = '' }: { children: ReactNode; tone?: string }) {
  return <div className={'notice ' + tone} role={tone === 'danger' ? 'alert' : 'status'}><AlertTriangle size={16} aria-hidden /><div>{children}</div></div>
}

export function LoadingState({ label, detail, compact = false }: { label: string; detail?: string; compact?: boolean }) {
  return <div className={'loading-state ' + (compact ? 'loading-compact' : '')} role="status">
    <LoaderCircle size={18} className="loading-spinner" aria-hidden />
    <div><strong>{label}</strong>{detail && <p>{detail}</p>}</div>
  </div>
}

export function Modal({ title, onClose, children, wide = false, className = '', style }: {
  title: string; onClose: () => void; children: ReactNode; wide?: boolean; className?: string; style?: CSSProperties
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} onCancel={event => { event.preventDefault(); onClose() }}
    className={'dialog native-dialog ' + (wide ? 'evidence ' : '') + className} aria-label={title} style={style}>
    <header className="dialog-header"><h2>{title}</h2><button className="btn icon" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
    {children}
  </dialog>
}

export function Tabs<T extends string>({ values, value, onChange, tour, className = '', renderLabel, label, orientation }: {
  values: readonly T[]; value: T; onChange: (value: T) => void; tour?: string; className?: string
  renderLabel?: (tab: T) => ReactNode; label?: string; orientation?: 'vertical'
}) {
  return <div className={'tabs ' + className} role="tablist" data-tour-anchor={tour} aria-label={label}
    aria-orientation={orientation}>{values.map((tab, index) =>
    <button key={tab} role="tab" aria-selected={value === tab} tabIndex={value === tab ? 0 : -1} onClick={() => onChange(tab)}
      onKeyDown={event => {
        let target = index
        if (event.key === 'ArrowRight' || (orientation === 'vertical' && event.key === 'ArrowDown')) target = (index + 1) % values.length
        else if (event.key === 'ArrowLeft' || (orientation === 'vertical' && event.key === 'ArrowUp')) target = (index + values.length - 1) % values.length
        else if (event.key === 'Home') target = 0
        else if (event.key === 'End') target = values.length - 1
        else return
        event.preventDefault()
        onChange(values[target])
        event.currentTarget.parentElement?.querySelectorAll('button')[target]?.focus()
      }}>{renderLabel ? renderLabel(tab) : tab}</button>)}</div>
}

export function Grid({ columns, rows, columnControl = false }: { columns: string[]; rows: ReactNode[][]; columnControl?: boolean }) {
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({})
  const table = useReactTable<ReactNode[]>({ data: rows, columns: columns.map<ColumnDef<ReactNode[]>>((name, index) => ({
    id: name, header: name, cell: ({ row }) => row.original[index], enableHiding: index > 0,
  })), state: { columnVisibility }, onColumnVisibilityChange: setColumnVisibility, getCoreRowModel: getCoreRowModel() })
  return rows.length ? <div className="scroll-table" tabIndex={0}>
    {columnControl && <details className="column-picker"><summary>Visible columns</summary><div className="actions">
      {table.getAllLeafColumns().filter(column => column.getCanHide()).map(column =>
        <label className="small" key={column.id}><input type="checkbox" checked={column.getIsVisible()} onChange={column.getToggleVisibilityHandler()} /> {column.id}</label>)}
    </div></details>}
    <table><thead>{table.getHeaderGroups().map(group => <tr key={group.id}>{group.headers.map(header =>
      <th scope="col" key={header.id}>{flexRender(header.column.columnDef.header, header.getContext())}</th>)}</tr>)}</thead>
      <tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>{row.getVisibleCells().map(cell =>
        <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}</tbody>
    </table>
  </div> : <p className="muted small">No records match this view.</p>
}

const PdfView = lazy(() => import('./pdf-view'))
const DocxView = lazy(() => import('./docx-view'))
const NO_PASSAGE_ANNOTATIONS: PassageAnnotation[] = []

export function EvidenceLinks({ items, open }: { items: Evidence[]; open: OpenEvidence }) {
  return <div className="actions">{items.filter(item => item.file).map((item, index) =>
    <button key={item.file + item.locator + index} onClick={() => open(item)} title={item.label || item.title} className="btn text evidence-link">
      <ExternalLink size={13} />{item.locator.startsWith('sheet:') ? item.locator.slice(6)
        : item.label || (item.title && item.section ? `${item.title} · ${item.section}` : item.title) || item.locator || 'Open source'}</button>)}</div>
}

export function SourceView({ source, locator, annotations }: {
  source: ExtractedSource; locator?: string; annotations?: PassageAnnotation[]
}) {
  const reviewMarks = annotations || NO_PASSAGE_ANNOTATIONS
  const split = locator?.startsWith('sheet:') ? locator.lastIndexOf('!') : -1
  const selectedSheet = split > 0 ? locator!.slice(6, split) : ''
  const [name, setName] = useState(selectedSheet || source.extraction?.sheets[0]?.name || '')
  const [filter, setFilter] = useState('')
  const [section, setSection] = useState('')
  const [zoom, setZoom] = useState(1)
  const [limit, setLimit] = useState(100)
  const sheets = source.extraction?.sheets || []
  const passages = source.extraction?.passages || []
  const chosen = sheets.find(sheet => sheet.name === name)
  const hit = passages.find(passage => passage.id === locator)
  const pdf = /\.pdf$/i.test(source.name)
  const word = /\.docx$/i.test(source.name)
  const [page, setPage] = useState(hit?.page || 1)
  const [mode, setMode] = useState<'Document' | 'Find text'>(() => word && hit && !reviewMarks.length ? 'Find text' : 'Document')
  const query = filter.trim().toLowerCase()
  const visible = passages.filter(passage => (!section || passage.section === section)
    && (!pdf || query || passage.page === page)
    && passage.text.replace(/\s+/g, ' ').toLowerCase().includes(query))
  const original = '/api/files/' + source.id + '/original'
  const textMode = mode === 'Find text' || !pdf && !word
  return <div className="stack">
    <div className="source-toolbar">
      {(pdf || word) && <Tabs values={['Document', 'Find text']} value={mode} onChange={setMode} />}
      <a className="btn" href={original}><Download size={15} /> Download original</a>
    </div>
    {source.error && <Notice tone="danger">{source.error}</Notice>}
    {source.extraction?.warning && <Notice tone="warn">{source.extraction.warning}</Notice>}
    {word && reviewMarks.length > 0 && <p className="small muted">Highlights and notes appear in this preview only. The downloaded original remains unchanged.</p>}
    {pdf && reviewMarks.length > 0 && <Notice tone="warn">This PDF preview supports page-linked annotations, but does not expose paragraph coordinates for precise boxes. Open Annotations to review the extracted passages.</Notice>}
    {chosen && <>
      <label className="field worksheet-sheet">Worksheet<select value={name} onChange={event => setName(event.target.value)}>{sheets.map(sheet => <option key={sheet.name}>{sheet.name}</option>)}</select></label>
      <WorksheetView key={chosen.name} sheet={chosen} locator={name === selectedSheet ? locator?.slice(split + 1) : undefined} />
    </>}
    {/\.(png|jpe?g|webp)$/i.test(source.name) && <img className="image-evidence" src={original + '?preview=true'} alt={source.name} />}
    {pdf && !textMode && passages.length > 0 && <>
      <div className="source-toolbar pdf-controls">
        <div className="actions">
          <button className="btn icon" aria-label="Previous PDF page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={17} /></button>
          <label className="actions small">Page<select aria-label="PDF page" value={page} onChange={event => setPage(Number(event.target.value))}>
            {passages.map(passage => <option key={passage.id} value={passage.page}>{passage.page}</option>)}
          </select> of {passages.length}</label>
          <button className="btn icon" aria-label="Next PDF page" disabled={page >= passages.length} onClick={() => setPage(page + 1)}><ChevronRight size={17} /></button>
        </div>
        <div className="actions">
          <label className="actions small">Zoom<select aria-label="PDF zoom" value={zoom} onChange={event => setZoom(Number(event.target.value))}>
            <option value={1}>Fit width</option><option value={1.25}>125%</option><option value={1.5}>150%</option>
          </select></label>
          <a className="btn text" href={original + '?preview=true#page=' + page} target="_blank" rel="noreferrer">Open PDF in new tab <ExternalLink size={14} /></a>
        </div>
      </div>
      <Suspense fallback={<LoadingState label="Opening PDF…" compact />}><PdfView url={original} page={page} zoom={zoom} /></Suspense>
    </>}
    {word && !textMode && <Suspense fallback={<LoadingState label="Opening Word document…" compact />}>
      <DocxView url={original} annotations={reviewMarks} focusLocator={locator}
        sections={reviewMarks.length ? passages.filter(passage => passage.kind === 'heading')
          .map(passage => ({ locator: passage.id, title: passage.text })) : []} />
    </Suspense>}
    {textMode && passages.length > 0 && <>
      <div className="document-search">
        <label className="field">Find in document<input type="search" placeholder="Enter a word or phrase" value={filter}
          onChange={event => { setFilter(event.target.value); setLimit(50) }} /></label>
        {!pdf && <label className="field">Section<select value={section} onChange={event => { setSection(event.target.value); setLimit(50) }}>
          <option value="">All sections</option>{Array.from(new Set(passages.map(passage => passage.section))).map(item => <option key={item}>{item}</option>)}
        </select></label>}
      </div>
      {!visible.length && <p className="muted small">No matching text.</p>}
      <div className="passage-list">
        {(hit && !pdf && !query && !section ? [hit, ...visible.filter(item => item.id !== hit.id)] : visible).slice(0, limit).map(passage => {
          const text = passage.text.replace(/\s+/g, ' ').trim()
          const match = query ? text.toLowerCase().indexOf(query) : -1
          const start = pdf ? Math.max(0, match - 80) : 0
          const end = pdf && query ? Math.min(text.length, start + 240) : text.length
          return <article key={passage.id} className={'passage' + (passage === hit ? ' highlight' : '')}>
            {pdf ? <button className="btn text" onClick={() => { setPage(passage.page || 1); setMode('Document') }}>Open page {passage.page}<ChevronRight size={15} /></button>
              : <span className="passage-locator small muted">{passage.section} · {passage.id.replace(/^p:/, 'Paragraph ').replace(/^t:/, 'Table ')}</span>}
            {passage.kind === 'heading' ? <h3>{text}</h3> : passage.rows?.length ?
              <Grid columns={passage.rows[0].map((column, index) => String(index + 1) + (column ? ' · ' + column : ''))} rows={passage.rows.slice(1)} />
              : <p>{start > 0 ? '…' : ''}{text.slice(start, end)}{end < text.length ? '…' : ''}</p>}
          </article>
        })}
      </div>
      {visible.length > limit && <button className="btn" onClick={() => setLimit(limit + 50)}>Show more passages</button>}
    </>}
  </div>
}

export function EvidenceDialog({ item, onClose, annotationsFor, onOpenManuscript }: {
  item: Evidence; onClose: () => void
  annotationsFor?: (source: ExtractedSource) => PassageAnnotation[]
  onOpenManuscript?: () => void
}) {
  const query = useQuery({ queryKey: ['file', item.file], queryFn: () => api<ExtractedSource>('/files/' + item.file) })
  const annotations = query.data && annotationsFor ? annotationsFor(query.data) : undefined
  const focused = annotations?.filter(entry => entry.locator === item.locator) || []
  return <Modal title={query.data?.name || 'Source evidence'} onClose={onClose} wide>
    {query.isPending && <LoadingState label="Opening source…" detail="Looking up the original file and cited location." />}
    {query.isError && <Notice tone="danger">{query.error.message}</Notice>}
    {annotations && annotations.length > 0 && onOpenManuscript && <div className="actions">
      <Tag text={annotations.length + ' labeled bounding boxes in manuscript'} tone="warn" />
      <button type="button" className="btn" onClick={() => { onClose(); onOpenManuscript() }}>Open full Manuscript view</button>
    </div>}
    {focused.length > 0 && <div className="evidence-focus-card stack">
      {focused.map((entry, index) => <div key={entry.title + index} className="stack">
        <div className="actions">
          <Tag text={entry.severity[0].toUpperCase() + entry.severity.slice(1).toLowerCase()} tone={entry.severity === 'critical' ? 'danger' : 'warn'} />
          <strong>{entry.title}</strong>
          <span className="small muted">{entry.section} · {entry.locator}</span>
        </div>
        {entry.reason && <p className="small"><strong>Issue:</strong> {entry.reason}</p>}
        <p className="small"><strong>Recommendation:</strong> {entry.action}</p>
      </div>)}
    </div>}
    {query.data && <SourceView key={item.file + item.locator} source={query.data} locator={item.locator} annotations={annotations} />}
  </Modal>
}
