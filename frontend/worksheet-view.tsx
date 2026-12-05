import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { display, type Sheet, type SheetCell } from './api'

const PAGE_SIZE = 24
const COLUMNS_PER_VIEW = 24
const typeName: Record<string, string> = { s: 'Text', n: 'Number', b: 'True or false', d: 'Date or time', e: 'Excel error', f: 'Formula' }

function columnName(column: number) {
  let name = ''
  for (let number = column; number > 0; number = Math.floor((number - 1) / 26)) {
    name = String.fromCharCode(65 + (number - 1) % 26) + name
  }
  return name
}

export default function WorksheetView({ sheet, locator }: { sheet: Sheet; locator?: string }) {
  const records = useMemo(() => {
    const byRow = new Map<number, Map<number, SheetCell>>()
    let width = 0
    for (const cell of sheet.cells) {
      if (!byRow.has(cell.row)) byRow.set(cell.row, new Map())
      byRow.get(cell.row)!.set(cell.column, cell)
      width = Math.max(width, cell.column)
    }
    return { byRow, numbers: [...byRow.keys()].sort((a, b) => a - b), width }
  }, [sheet])
  const initial = sheet.cells.find(cell => cell.address === locator)
  const [selection, setSelection] = useState(initial)
  const [filter, setFilter] = useState('')
  const [offset, setOffset] = useState(() => initial ? Math.max(0, records.numbers.indexOf(initial.row) - 2) : 0)
  const [columnOffset, setColumnOffset] = useState(() => initial ? Math.floor((initial.column - 1) / COLUMNS_PER_VIEW) * COLUMNS_PER_VIEW : 0)
  const viewport = useRef<HTMLDivElement>(null)
  const target = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!target.current || !viewport.current) return
    const bounds = target.current.getBoundingClientRect()
    const area = viewport.current.getBoundingClientRect()
    if (bounds.left < area.left + 38 || bounds.right > area.right) {
      viewport.current.scrollLeft += bounds.left - area.left - 45
    }
  }, [selection, offset, columnOffset])
  const query = filter.trim().toLowerCase()
  const hits = /^\$?[a-z]+\$?\d+$/.test(query)
    ? sheet.cells.filter(cell => cell.address.toLowerCase() === query.replaceAll('$', ''))
    : null
  const rows = query ? [...new Set((hits?.length ? hits : sheet.cells.filter(cell =>
    display(cell.value).toLowerCase().includes(query))).map(cell => cell.row))].sort((a, b) => a - b) : records.numbers
  const window = rows.slice(offset, offset + PAGE_SIZE)
  const columns = Array.from({ length: Math.min(COLUMNS_PER_VIEW, Math.max(0, records.width - columnOffset)) },
    (_, index) => index + 1 + columnOffset)
  const firstRow = records.byRow.get(1)
  const headings = firstRow && [...firstRow.values()].filter(cell => typeof cell.value === 'string').length >= 3 ? firstRow : undefined
  function search(value: string) {
    setFilter(value)
    setOffset(0)
    const address = value.trim().toUpperCase().replaceAll('$', '')
    if (!/^[A-Z]+\d+$/.test(address)) return
    const cell = sheet.cells.find(item => item.address === address)
    if (cell) {
      setSelection(cell)
      setColumnOffset(Math.floor((cell.column - 1) / COLUMNS_PER_VIEW) * COLUMNS_PER_VIEW)
    }
  }
  return <div className="stack">
    <div className="worksheet-controls">
      <label className="field">Find a cell or value
        <input type="search" placeholder="Try H118 or TNTC" value={filter} onChange={event => search(event.target.value)} />
      </label>
      <div className="actions">
        <button className="btn icon" aria-label="Previous worksheet rows" disabled={offset === 0}
          onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}><ChevronLeft size={17} /></button>
        <span className="small muted">{window.length ? 'Rows ' + window[0] + '–' + window.at(-1) : 'No matching rows'}</span>
        <button className="btn icon" aria-label="Next worksheet rows" disabled={offset + PAGE_SIZE >= rows.length}
          onClick={() => setOffset(offset + PAGE_SIZE)}><ChevronRight size={17} /></button>
      </div>
      {records.width > COLUMNS_PER_VIEW && <div className="actions">
        <button className="btn icon" aria-label="Previous worksheet columns" disabled={columnOffset === 0}
          onClick={() => setColumnOffset(columnOffset - COLUMNS_PER_VIEW)}><ChevronLeft size={17} /></button>
        <span className="small muted">Columns {columnName(columns[0])}–{columnName(columns.at(-1) || 1)}</span>
        <button className="btn icon" aria-label="Next worksheet columns" disabled={columnOffset + COLUMNS_PER_VIEW >= records.width}
          onClick={() => setColumnOffset(columnOffset + COLUMNS_PER_VIEW)}><ChevronRight size={17} /></button>
      </div>}
    </div>
    {selection && <div className="worksheet-selection" aria-live="polite">
      <div className="actions"><code>{selection.address}</code><strong>{selection.value === null ? '—' : String(selection.value)}</strong>
        <span className="small muted">{selection.row !== 1 && headings?.get(selection.column)?.value ? display(headings.get(selection.column)?.value)
          : typeName[selection.type] || 'Saved value'}</span></div>
      {selection.formula && <details key={selection.address}><summary>Formula saved in Excel</summary><code>{selection.formula}</code></details>}
    </div>}
    {!!window.length && <div className="worksheet-grid" ref={viewport} tabIndex={0} aria-label={sheet.name + ' worksheet rows'}>
      <table className="worksheet-table" aria-label={sheet.name + ' worksheet'}
        style={{ width: 2.75 + columns.length * 6.2 + 'rem' }}>
        <thead><tr><th scope="col" aria-label="Row number">#</th>{columns.map(column =>
          <th scope="col" key={column} aria-label={columnName(column)}>
            <span className="worksheet-letter">{columnName(column)}</span>
            {headings?.get(column) && <span className="worksheet-field-name">{display(headings.get(column)?.value)}</span>}
          </th>)}</tr></thead>
        <tbody>{window.map(number => <tr key={number} className={selection?.row === number ? 'worksheet-active-row' : undefined}>
          <th scope="row">{number}</th>{columns.map(column => {
            const cell = records.byRow.get(number)?.get(column)
            const active = !!cell && cell.address === selection?.address
            return <td key={column}>{cell && <button
              className="worksheet-cell" ref={active ? target : undefined} aria-pressed={active}
              aria-label={cell.address + ', ' + display(cell.value)} onClick={() => setSelection(cell)}
              title={cell.address + ' · ' + display(cell.value)}>{display(cell.value)}</button>}</td>
          })}
        </tr>)}</tbody>
      </table>
    </div>}
  </div>
}
