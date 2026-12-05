import { useState, type FormEvent } from 'react'
import { post, type Evidence, type SourceFile } from './api'
import { Modal, Notice } from './ui'
import type { StartJob } from './workspace'

export interface Approval {
  kind: string; target: string; title: string; evidence?: Evidence[]; text?: string
}

export function ApprovalDialog({ item, audit, files, startJob, close }: {
  item: Approval; audit: string | null; files: SourceFile[]; startJob: StartJob; close: () => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [evidence, setEvidence] = useState('')
  const [target, setTarget] = useState(item.target)
  const [locator, setLocator] = useState('')
  const [status, setStatus] = useState(item.kind === 'revision' ? 'proposed' : 'approved')
  const { kind } = item
  const targetIsScientific = (name: string) => kind === 'scientific' && target === name
  const requiresPrimary = kind === 'control' || kind === 'plate_correction' ||
    kind === 'scientific' && ['plate-inventory', 'controls', 'lab-policy', 'above-range-mca', 'dilution-review', 'laboratory-validation'].includes(target)
  const candidates = files.filter(file => file.extracted && (!requiresPrimary || ['laboratory evidence', 'plate photograph'].includes(file.role)))
  const text = (name: string, title: string, type = 'text', initial?: string) => <label className="field">{title}<input name={name} type={type} defaultValue={initial} required /></label>
  const options = (name: string, title: string, values: [string, string][]) => <label className="field">{title}<select name={name}>{values.map(([value, label]) =>
    <option key={value} value={value}>{label}</option>)}</select></label>
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    const form = new FormData(event.currentTarget)
    const raw = (key: string) => String(form.get(key) || '')
    let value: Record<string, unknown> = {}
    if (kind === 'plate_correction') value = { count: raw('count') }
    if (kind === 'control') value = { medium: raw('medium'), allocation: raw('allocation'), type: raw('type'), date: raw('date'), result: raw('count') }
    if (targetIsScientific('lab-policy')) value = { PCA: [Number(raw('pca_low')), Number(raw('pca_high'))], MCA: [Number(raw('mca_low')), Number(raw('mca_high'))],
      volume_ml: Number(raw('volume')), dilution_basis: raw('basis') }
    if (targetIsScientific('plate-inventory')) value = { includes_controls: raw('includes'), allocation: raw('allocation') }
    if (targetIsScientific('sensory-seven')) value = { category: raw('category') }
    if (kind === 'analysis_plan') value = { alpha: Number(raw('alpha')), multiplicity: raw('multiplicity'), endpoints: form.getAll('endpoint'),
      unquantified: 'complete pairs with separate disclosure', correlation_aggregation: 'matched log mean' }
    if (kind === 'revision') value = { text: raw('revision'), locator }
    if (kind === 'citation') value = { support: raw('support') }
    const refs = evidence ? [{ file: evidence, locator: '' }] : item.evidence?.slice(0, 4) || []
    try {
      const result = await post<{ job: string }>('/decisions', { audit, kind, target, note: raw('note'), value, state: status, evidence: refs })
      startJob(result.job); close()
    } catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }
  return <Modal title={item.title} onClose={close}><form className="stack" onSubmit={submit}>
    {kind === 'citation' && item.text && <blockquote className="notice small">{item.text}</blockquote>}
    {item.kind === 'scientific' && !item.target && <label className="field">Research decision<select value={target} onChange={event => setTarget(event.target.value)} required>
      <option value="">Choose decision</option>{[
        ['study-scope', 'Sampling scope and excluded stall'], ['sampling-dates', 'Collection dates and times'], ['plate-inventory', 'Plate inventory and controls overlap'],
        ['lab-policy', 'Laboratory calculation basis'], ['controls', 'Control evidence disposition'], ['laboratory-validation', 'Approve laboratory validation'], ['above-range-mca', 'Above-range MCA handling'],
        ['dilution-review', 'Dilution screening review'], ['method-description', 'Laboratory method description'], ['objective-two', 'Objective 2 wording'],
        ['sensory-seven', 'Sensory score 7'], ['sanitary-thresholds', 'Sanitary score interpretation'],
      ].map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>}
    {kind === 'control' && <><label className="field">Control ID<input value={target} onChange={event => setTarget(event.target.value)} required /></label>
      {options('medium', 'Medium', [['PCA', 'PCA'], ['MCA', 'MCA']])}{text('allocation', 'Sample, stall, or batch')}{text('type', 'Control type')}{text('date', 'Recorded date', 'date')}</>}
    {(kind === 'control' || kind === 'plate_correction') && text('count', 'Documented colony count or TNTC / TFTC')}
    {targetIsScientific('lab-policy') && <div className="two-col">
      {text('pca_low', 'PCA lower limit', 'number')}{text('pca_high', 'PCA upper limit', 'number')}
      {text('mca_low', 'MCA lower limit', 'number')}{text('mca_high', 'MCA upper limit', 'number')}
      {text('volume', 'Documented calculation volume (mL)')}{text('basis', 'Documented dilution basis')}
    </div>}
    {targetIsScientific('plate-inventory') && <>
      {options('includes', 'Do reported medium totals include controls?', [['yes', 'Yes'], ['no', 'No']])}{text('allocation', 'Documented control allocation')}</>}
    {targetIsScientific('sensory-seven') && options('category', 'Approved score 7 category', [['Fresh', 'Fresh'], ['Borderline', 'Borderline'], ['Spoiled or unacceptable', 'Spoiled or unacceptable']])}
    {kind === 'analysis_plan' && <>
      {text('alpha', 'Significance level', 'text', '0.05')}
      {options('multiplicity', 'Multiplicity adjustment', [['holm', 'Holm'], ['none', 'None']])}
      <fieldset className="actions"><legend>Primary endpoints</legend><label><input type="checkbox" name="endpoint" value="PCA" defaultChecked /> TPC</label>
        <label><input type="checkbox" name="endpoint" value="MCA" defaultChecked /> Presumptive coliform</label></fieldset>
      <p className="small">The implemented plan uses two-sided paired differences, matched log means for correlation, and complete pairs with explicit disclosure of unquantified observations. Record why this handling is appropriate.</p>
    </>}
    {kind === 'revision' && <>
      <label className="field">Paragraph to replace<select value={locator} onChange={event => setLocator(event.target.value)} required={status === 'approved'}>
        <option value="">Choose linked DOCX paragraph</option>{(item.evidence || []).filter(row => row.locator.startsWith('p:') &&
          files.some(file => file.id === row.file && file.role === 'manuscript' && file.active)).map(row =>
          <option key={row.locator} value={row.locator}>{row.label || row.locator}</option>)}</select></label>
      <label className="field">Revision wording<textarea name="revision" defaultValue={item.text} required /></label>
    </>}
    {kind === 'citation' && options('support', 'Claim evaluation', [['supports', 'Supports the claim'], ['partial', 'Partial support'], ['unsupported', 'Unsupported']])}
    <label className="field">Decision rationale<textarea name="note" minLength={3} required /></label>
    <label className="field">Supporting evidence<select value={evidence} onChange={event => setEvidence(event.target.value)} required={requiresPrimary}>
      <option value="">{item.evidence?.length && !requiresPrimary ? 'Use linked source passages / cells' : 'Choose an imported evidence file'}</option>
      {candidates.map(file => <option key={file.id} value={file.id}>{file.name}</option>)}</select></label>
    {requiresPrimary && !candidates.length && <Notice tone="warn">Upload supporting laboratory evidence before recording this decision.</Notice>}
    {kind === 'revision' && <label className="field">Decision<select value={status} onChange={event => setStatus(event.target.value)}>
      <option value="proposed">Save proposed revision</option><option value="approved">Approve revision wording</option><option value="rejected">Reject revision wording</option></select></label>}
    {error && <Notice tone="danger">{error}</Notice>}
    <div className="actions"><button className="btn primary" type="submit" disabled={busy || !target || requiresPrimary && !candidates.length}>{busy ? 'Saving…' : 'Record decision'}</button></div>
  </form></Modal>
}
