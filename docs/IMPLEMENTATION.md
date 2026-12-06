# KIESIS implementation roadmap

The development roadmap tracks engineering verification. The eight research phases are computed in the app from evidence, decisions, and dependencies.

| Phase | Depends on | Acceptance | Status |
| --- | --- | --- | --- |
| Foundation | Source inventory | Six originals, one historical report, clickable sources, retry and restart | Import, SSE, file version, and restart tests passed. Frontend compiled. |
| Audits and laboratory QC | Foundation | Actual sample and plate joins, manuscript findings, reconciliation and screening | Source audit acceptance passed, including 256 unique plates and 22 of 26 screening flags. |
| Datasets and statistics | Audits and QC | Source-linked arithmetic, reference statistics, correction and invalidation | Verified eight TPC pairs and seven complete presumptive coliform pairs with an independent calculation from the selected workbook. Paired t values, raw and Holm-adjusted p-values, and intervals matched. Scientific approval is pending. |
| Guided revision and research assistance | Findings and dataset capabilities | Working tasks, evidence, recheck, offline answers, opt-in integrations | The welcome page opens the existing workspace routes. The roadmap exposes all eight research phases with live verified counts and their tasks. |
| Reports and defense | Current findings and analysis | Traceable exports, review material, final readiness gates | Export tests reopened DOCX, PDF and XLSX and verified CSV, PNG and SVG. Final defense export was blocked as intended. |
| Verification and release | All feature phases | Fresh launch, backup/restore, end-to-end workflow, offline and responsive tests | Build, backend suite, and serial Edge workflow pass. The restarted server reports Gemini available, and the live Ask KIESIS dropdown enables it. |

## Source inventory

The private workspace contains one proposal DOCX, a historical alignment audit in DOCX and PDF, and three overlapping XLSX workbooks. The paper presents plans for 66 samples and an outline/appendices for 22, while the workbooks record 16 samples from 8 stalls. The four raw long views and two wide plate views agree on 256 unique sample plates. Book1 contains 151 cached CFU formula errors. The historical 57/100 score is a reviewer heuristic. All preliminary bacterial analyses remain provisional.

## Release verification

- The Windows launcher served KIESIS at http://127.0.0.1:8765/. All six original hashes matched the stored import records.
- Twelve backend tests cover immutable imports, failure recovery, source traceability, audit revisions, statistical regression, scientific approval invalidation, exports, backup/restore, Gemini settings, and safe provider-error reporting.
- The production frontend build and the Edge workflow passed. The browser test covered desktop import, cell evidence, PDF preview, Word download, a tablet overflow check, and evidence submission on a 360px viewport.
- A generated statistical PDF was rendered and visually reviewed. DOCX files passed structural reopen tests. Full Word page-layout verification awaits the document rendering runtime. Gemini loads `GEMINI_API_KEY` from the private root `.env`, exposes provider availability to the assistant UI, and defaults to `gemini-3.5-flash-lite`; twelve backend tests pass, including dotenv, assistant-settings, and key-redaction error handling. No live Gemini request was sent, so credential validity and remote model access remain unverified.
- Deployment scan: the production build passed, `npm audit` found no vulnerabilities, `uv pip check` passed, and the Edge workflow passed when run after the build completed. Google returned 404 for the previous `gemini-2.5-flash` default; KIESIS now defaults to `gemini-3.5-flash-lite`. After restart, the live settings endpoint reports Gemini available and the Ask KIESIS dropdown enables it. API failures show safe status-specific diagnostics. No live generation request was made; this release remains loopback-only.
- Statistics page styling was restored for the workbench, section navigation, and SVG plots. The browser regression asserts the navigation grid and unfilled chart axis; Edge visual verification passed with no horizontal overflow at 360px.
- A persistent floating Ask KIESIS launcher now opens a screen-aware chat on every workspace page. It reuses the existing source retrieval, keeps offline answers as the default, retains explicit consent for external providers, identifies source sections, and labels shortened excerpts. Semantic prompts require direct evidence-cited answers, prohibit unsupported regulatory claims, and only return draft revisions when explicitly requested; offline panel preparation now lists concrete possible questions. Verification: production build passed, Edge workflow passed with a Statistics-context chat check, and all 13 backend tests passed. No live Gemini generation was sent.
- Current research priority is laboratory plate reconciliation. Final statistics and defense readiness require research evidence and approvals.

## Selected workbook

Current checks and statistics use `Thesis_Consolidated_with_CFU (1).xlsx`. The two earlier Excel files can be opened from the file history. To change the analysis source, choose **Use for analysis** on a saved workbook. The next check uses that workbook and refreshes the results and task list.

The selected workbook independently reproduced 16 meat samples, eight matched stall pairs, and 256 sample plates. All current plate evidence points to that workbook. The twelve backend tests and the Edge workflow passed, including a check for the active workbook on Overview and the 360px layout.

The evidence viewer opens rendered PDF pages and a formatted Word preview. It shows workbook evidence in a read-only worksheet grid and highlights the cited cell. The roadmap shows an interactive path to defense with a separate list of tasks that can proceed in parallel.

Help is available from the top bar. It opens tips for the current screen, a six-step guided tour, or Ask KIESIS. The browser workflow verifies Back, Escape, replay, focus on the question box, and loading messages during real requests. The tour spotlight was also checked at desktop and 360px widths with both motion preferences.

## Statistical workbench

The welcome page links directly to the manuscript, dataset, statistics, and roadmap. Statistics opens with the workbook and approval status, the paired sample count, and a morning-to-afternoon plot with a selectable stall. The output menu opens the interval plot, paired test tables, Q–Q and difference plots, exploratory correlation, figures, and saved analyses. The reading guide explains pairing, p-values, uncertainty, and the checks needed for the final thesis.

The selected workbook produced a mean afternoon-minus-morning change of +0.823 log₁₀ CFU/g for total plate count (8 pairs, 95% interval 0.156–1.490) and +1.375 for presumptive coliform count (7 pairs, 95% interval 0.236–2.513). Both Holm-adjusted p-values were 0.044824 under the current plan. These runs are provisional. Several stalls share sampling dates, the samples are small, and Stall 4 afternoon presumptive coliform is above range. Lab records, counting rules, and scientific approvals still determine what the final thesis can report.

The live roadmap has one verified task of 32. Laboratory validation is the next phase with actionable work. Reconcile the 256 recorded sample plates with the reported total before laboratory and dataset approval. Research scope, literature review, and field record checks can proceed in parallel.

The Word preview keeps section links inside the document frame, with annotation counts beside manuscript headings. It matches split paragraphs across page breaks while keeping page headers and footers out of passage matching. Choosing the original view removes the marks and section sidebar and restores the document's full preview width; the source download remains unchanged.

Verification passed for the production build, all 14 backend tests, and the Edge end-to-end workflow. Live browser checks covered the landing page, Statistics, and Roadmap at 360 px, plus the Statistics guide and plots at 320 px in dark mode. The local server is running on port 8765.

## Dataset workbench

The Dataset overview shows the selected workbook, sample and pair totals, a filterable chart of plate readings, and the route from raw readings to analysis. The table views provide status filters, result counts, and source-cell links. The worksheet list shows names above their cell and formula counts on narrow screens.

The Sanitary view groups checklist entries into one table per stall, with Yes/No/Unknown totals and the original source-cell links kept on each item. Edge workflow verification confirmed eight stall groups and all eight checklist rows for Stall 1.

The production build and Edge workflow passed. Live verification from the selected workbook confirmed that the TNTC chart category opens 40 of 256 plate records, the above-range CFU filter finds one result, and its evidence opens Raw Counts cell H118. All nine views fit a 360 px screen. The worksheet list, keyboard navigation, and workbook import modal also passed at 320 px.

## Overview and research roadmap

Overview puts the current task, its evidence, and research readiness first. Study records, priority findings, and expandable project details sit below. Roadmap uses the same next task and shows all eight phases in one map with verified counts and readiness per phase. The phase view, checklist, and ready-task list open the relevant task. The dependency view links directly to the required tasks. Parallel work and waiting-for-evidence actions are available beside the current task.

The production build, Edge workflow, and backend roadmap test passed. Live browser checks confirmed the shared plate-reconciliation task, all eight phases, navigation from the statistics task to its dataset prerequisite, and the literature review shortcut. Both pages fit at 768, 360, and 320 px.

Removed decorative overlines across KIESIS. Phase names now sit with their task headings and analysis status sits beside the Statistics guide button. The production build and Edge workflow passed. Live desktop and 320 px checks covered all routes and Help, including the attachment dropdown.

## Gemini assistant, UI/UX polish, and deployment readiness

- Fixed Gemini assistant grounding and response handling in `backend/assistant.py` and `backend/app.py`: empty `GEMINI_MODEL` values now fall back cleanly to `gemini-3.5-flash-lite`, non-thought response parts and fenced JSON are extracted safely, and live `workspace_summary` plus priority-finding evidence are supplied so Gemini answers next-task, readiness, and panel-preparation questions accurately with citations. Ask KIESIS now prioritizes active manuscript (`eto muna.docx`) passages ahead of datasets and the historical alignment scan, always attaches numbered clickable **Referenced sources** and context-aware **Guided next steps** action buttons (`guided_actions()`), and clicking any `eto muna.docx` reference opens the rendered Word manuscript directly with severity-coded bounding boxes, inline severity/title label badges, a focus highlight ring, and a **Jump to cited box** link. Live `gemini-3.5-flash-lite` verification succeeded against the active workspace snapshot without exposing credentials.
- Upgraded UI/UX across all screens in `frontend/styles.css`, `frontend/welcome.tsx`, `frontend/research.tsx`, `frontend/guidance.tsx`, and `frontend/management.tsx`: restored the original icon-based Welcome "From evidence to defense" stepper and Overview next-task icon layout (removing raster illustrations), styled the Roadmap phase-connection flow diagram, aligned Manuscript header controls, added semantic status tags in Workspace Settings, expandable Defense Q&A cards, accent-framed Ask KIESIS answers, subtle panel elevation, hover feedback, and reduced-motion safeguards.
- Deployment readiness: synced `.venv` alongside `.venv314` (`uv pip check` passed with 44 compatible packages), confirmed `npm audit --omit=dev` found 0 vulnerabilities, verified `.gitignore` excludes private research files, `data/`, and `.env*`, and ran full verification: `npm run build` passed, all 15 backend pytest tests passed on `.venv314`, and the Playwright Edge E2E desktop/768px/360px workflow passed (`1 passed`).
