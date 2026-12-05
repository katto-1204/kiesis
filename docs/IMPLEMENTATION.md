# KIESIS implementation roadmap

The development roadmap tracks engineering verification. The eight research phases are computed in the app from evidence, decisions, and dependencies.

| Phase | Depends on | Acceptance | Status |
| --- | --- | --- | --- |
| Foundation | Source inventory | Six originals, one historical report, clickable sources, retry and restart | Import, SSE, file version, and restart tests passed. Frontend compiled. |
| Audits and laboratory QC | Foundation | Actual sample and plate joins, manuscript findings, reconciliation and screening | Source audit acceptance passed, including 256 unique plates and 22 of 26 screening flags. |
| Datasets and statistics | Audits and QC | Source-linked arithmetic, reference statistics, correction and invalidation | Reference t/p values matched. The correction test changed the derived dataset and preserved source counts. |
| Guided revision and research assistance | Findings and dataset capabilities | Working tasks, evidence, recheck, offline answers, opt-in integrations | Revised-source, roadmap dependency, and offline source-citation test passed. |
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
