import type { Evidence } from './api'

export interface Issue {
  id: string; rule: string; title: string; severity: string; objectives: number[]; status: string
  actual: string; action: string; expected: string; evidence: Evidence[]; decision: string | null
}
export interface Sample {
  id: string; stall: number; period: string; barangay: string | null; dates: string[]; evidence: Evidence[]
}
export interface Scope {
  samples: Sample[]; stalls: number; pairs: number; barangays: Record<string, number>; plates: Record<string, number>
  missing_plates: string[]; dates: string[]; rounds: number; rounds_status: string
}
export interface Plate {
  id: string; sample: string; stall: number; period: string; medium: string; barangay: string | null; replicate: number
  dilution: number; count: number | string | null; state: string; classification: string; correction: string | null
  evidence: Evidence[]; observations: { original: string | number | null; source: Evidence | null }[]
}
export interface FieldRow {
  stall: number; period?: string; sample?: string; item?: string; score?: number; scores?: number[]; note?: string
  total?: number; category?: string; parameter?: string; value?: number; date?: string; original?: unknown
  recorded_time?: unknown; status: string; evidence: Evidence[]
}
export interface Result {
  id: string; sample: string; medium: string; stall: number; period: string; status: string
  value: number | null; log: number | null; recorded: number | null; difference: number | null
  selection: (number | null)[]; selected_plates: string[]; criteria: number[]; sum: number | null
  denominator: number | null; policy: string; evidence: Evidence[]; workbook_evidence: Evidence[]
}
export interface Decision {
  id: string; kind: string; target: string; state: string; note: string; value: Record<string, unknown> | null
  evidence: Evidence[]; basis: string | null; created: string
}
export interface Laboratory {
  inventory: { recorded: Record<string, number>; reported: Record<string, number>; conditional_gap: number;
    reconciliation: Decision | null; reported_growth: string; overlap_gap: number }
  controls: { id: string; medium: string; allocation: string; date: string; result: number | string; evidence: Evidence[] }[]
  criteria: Record<string, number[]>; criteria_status: string; scenarios: Record<string, Record<string, number>>
  results: Result[]
  dilution_checks: { id: string; first: number; second: number; first_mean: number; second_mean: number; flag: boolean; evidence: Evidence[] }[]
  replicate_flags: { id: string; counts: number[]; evidence: Evidence[] }[]
  medium_flags: { sample: string; PCA: number; MCA: number; evidence: Evidence[] }[]
}
export interface DataSheet {
  file: string; name: string; sheet: string; rows: number; cells: number; formulas: number; errors: number
}
export interface Snapshot {
  scope?: Scope; laboratory?: Laboratory; manuscript?: string; issues?: Issue[]; plates?: Plate[]
  field?: Record<'sensory' | 'sanitary' | 'environment', FieldRow[]>; sheets?: DataSheet[]
  historical?: { score: number; report_count: number; source_files: { id: string; name: string }[] }
  statistics?: StatisticsResult
  roadmap?: RoadmapResult
  alignment?: Alignment[]
  literature?: Literature
  semantic?: { status: string; answer: string; sources: Evidence[]; proposals: string[] }
}

export interface ResearchTask {
  id: string; phase: number; title: string; requirements: string; dependencies: string[]; blocked_by: string[]
  status: string; issue: Issue | null; manual: boolean
  waiting_reason: string | null
}
export interface RoadmapResult {
  tasks: ResearchTask[]; phases: { number: number; name: string; verified: number; total: number }[]
  next: string | null; verified: number; blocked: number; total: number; critical: number; defense_ready: boolean
  adviser_approval: boolean
}
export interface Alignment {
  objective: number; title: string; variables: string; instrument: string; data: string; method: string
  results: string; discussion: string; conclusion: string; status: string; evidence: Evidence[]
}
export interface Literature {
  entries: { id: string; author: string; year: string; text: string; doi: string | null; url: string | null; status: string; evidence: Evidence[] }[]
  citations: { id: string; text: string; claim: string; status: string; support: string; evidence: Evidence[] }[]
  topics: { topic: string; status: string; evidence: Evidence[] }[]
}

export interface AnalysisTable { number: number; title: string; columns: string[]; rows: unknown[][] }
export interface Comparison {
  n: number; df: number | null; t: number | null; p: number | null; ci_low: number | null; ci_high: number | null
  mean_difference: number | null; d_z: number | null; wilcoxon: number | null; wilcoxon_p: number | null; difference: number[]
  holm_p?: number | null
  am: MeasurementSummary; pm: MeasurementSummary
  excluded: { stall: number; reason: string }[]
  assumptions: { shapiro_w: number | null; shapiro_p: number | null; ties: number; zeros: number; qq: number[][]; outliers: number[] }
}
interface MeasurementSummary { n: number; mean: number | null; sd: number | null; minimum: number | null; maximum: number | null }
export type AnalysisSample = Sample & { PCA: Result; MCA: Result; sensory: FieldRow | null; environment: Record<string, number> }
export interface AnalysisPair {
  stall: number; AM: AnalysisSample | null; PM: AnalysisSample | null; sanitary: number | null
  eligibility: Record<string, boolean>; exclusion: Record<string, string | null>; differences: Record<string, number | null>
}
export interface StatisticsResult {
  status: string; samples: AnalysisSample[]; pairs: AnalysisPair[]; tables: AnalysisTable[]; paired: Record<string, Comparison>
  spearman: Record<string, { n: number; rho: number | null; p: number | null; mode: string; points: { stall: number; score: number; load: number }[] }>
  plan: Record<string, unknown>; blockers: string[]; plan_approved: boolean; data_approved: boolean; lab_approved: boolean
  dataset_hash: string; shared_dates: string[]; software: Record<string, string>
}
