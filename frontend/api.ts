export class ApiError extends Error {
  constructor(message: string, public readonly status: number) { super(message) }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch('/api' + path, options)
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = typeof body?.detail === 'string' ? body.detail : 'The request could not be completed.'
    throw new ApiError(detail, response.status)
  }
  return response.json() as Promise<T>
}

export function post<T>(path: string, data?: unknown): Promise<T> {
  if (data instanceof FormData) return api<T>(path, { method: 'POST', body: data })
  return api<T>(path, {
    method: 'POST',
    headers: data === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
}

export interface ResearchProfile {
  name: string
  researcher: string
  institution: string
  college: string
  title: string
  objectives: string[]
  proposed_objective_2: string
  roles: string[]
  seed_available: boolean
  starter_dataset: string
}

export interface SourceFile {
  id: string
  name: string
  role: string
  report_group: string | null
  sha: string
  size: number
  created: string
  error: string | null
  active: number
  extracted: boolean
}

export interface Evidence {
  file: string
  locator: string
  label?: string
  title?: string
  section?: string
  text?: string
}

export interface Passage {
  id: string
  section: string
  kind: string
  text: string
  rows?: string[][]
  page?: number
}

export interface PassageAnnotation {
  locator: string
  text: string
  section: string
  rows?: string[][]
  title: string
  severity: string
  reason?: string
  action: string
}

export interface DocumentSection {
  locator: string
  title: string
}

export interface SheetCell {
  address: string
  row: number
  column: number
  value: string | number | boolean | null
  formula: string | null
  type: string
  cached_type: string | null
  format: string
}

export interface Sheet {
  name: string
  cells: SheetCell[]
  merges: string[]
  rows: number
  columns: number
}

export type ExtractedSource = SourceFile & {
  extraction: { passages: Passage[]; sheets: Sheet[]; warning?: string } | null
}

export interface AuditJob {
  id: string
  status: string
  stage: string
  error: string | null
  sequence: number
}

export interface State<T> {
  snapshot: T
  audit: string | null
  stale: boolean
  job: AuditJob | null
  activity: { id: number; action: string; target: string; created: string }[]
}

export const display = (value: unknown) =>
  value === null || value === undefined || value === '' ? '—'
    : typeof value === 'number' && !Number.isInteger(value) ? Number(value.toPrecision(6)).toString()
      : String(value)
