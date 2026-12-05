# KIESIS

KIESIS is the local research workspace for Kimberlee P. Santos’s retail pork thesis. It imports research files, checks evidence and calculations, records decisions, and prepares research reports.

For detailed local startup and a manual, no-AI research workflow, see the [Manual Startup and Research Guide](docs/MANUAL_GUIDE.md).

## Run on Windows

Install Python 3.14, uv, and Node.js 22 or later. Run the setup command from this folder.

```powershell
.\Start-KIESIS.ps1 -Setup
```

Subsequent launches use `.\Start-KIESIS.ps1`. KIESIS opens at `http://127.0.0.1:8765/`. Setup downloads dependencies. Core audit, calculations, search, reports, and backup work offline after installation.

1. Select **Get started**, confirm the research profile, and open **Import research materials**.
2. Choose **Import thesis files and selected workbook**. The included workbook is **Thesis_Consolidated_with_CFU (1).xlsx**.
3. Follow **Continue task** on Overview. Open evidence links to inspect the exact passage or worksheet cell.
4. Record a supported decision or correction and review the automatic recheck.
5. Generate a report or a backup under Workspace. Final analysis and defense status require current approvals.

Uploaded and derived private data live in `data/`. Set `KIESIS_DATA` before launch to use a different local data directory. Backups include the database and its referenced file objects. Restore saves a recovery ZIP in the data directory before replacing the workspace.

KIESIS uses one workbook for analysis. A newly imported workbook is saved in **Workspace → Files**. Choose **Use for analysis** there to switch versions when ready.

Select **Help** in the top bar for tips about the current screen, a guided tour, or a shortcut to **Ask KIESIS**. The tour ends at the question box so you can try it right away.

## Manual research workflow

KIESIS does not require an AI provider for audits, calculations, source search, reports, or backups. Use the Roadmap to follow the current task and its prerequisites; the eight phases are:

1. **Research alignment:** verify the actual stalls, samples, dates, exclusions, objectives, and deviations against field records.
2. **Laboratory validation:** reconcile plate and control records, check counting rules and flagged readings, and document evidence-backed dispositions.
3. **Dataset preparation:** compare workbook versions, follow source-cell links, resolve conflicts, then select and approve one traceable analysis dataset.
4. **Statistical analysis:** review the approved plan, matched pairs, exclusions, assumptions, effect sizes, intervals, and sensitivity checks.
5. **Manuscript revision:** work through passage annotations and citations; save revisions as new versions and rerun checks.
6. **Results and discussion:** use only current approved results; check every table and claim against its source and state limitations.
7. **Manuscript completion:** finish and proofread the conclusions, recommendations, abstract, appendices, and references against approved evidence.
8. **Final defense preparation:** resolve critical findings and record the required scientific, adviser, and institutional reviews.

At each step, open evidence links and verify the source paragraph, table, or workbook cell before recording a correction or approval. Keep original files unchanged. Preliminary results, historical review scores, and software readiness are not scientific or institutional approval. For detailed phase gates, current evidence cautions, and recovery steps, see the [Manual Startup and Research Guide](docs/MANUAL_GUIDE.md).

## Optional providers

The assistant defaults to local evidence lookup and research guidance. Ollama uses `KIESIS_OLLAMA_MODEL` and a local service on `127.0.0.1:11434`. Configure an OpenAI-compatible service with `KIESIS_OPENAI_MODEL`, `KIESIS_OPENAI_KEY`, and optionally `KIESIS_OPENAI_BASE` as an HTTPS API base. For Gemini, put `GEMINI_API_KEY` in the private root `.env`; KIESIS loads it on startup and defaults to `gemini-3.5-flash-lite`. Set `GEMINI_MODEL` to override the model. The existing `KIESIS_GEMINI_KEY` and `KIESIS_GEMINI_MODEL` names are also supported. Each external request asks before transmitting selected excerpts. Optional OpenAlex DOI lookup can use `KIESIS_OPENALEX_KEY`.

To enable automatic semantic review, set KIESIS_AUTO_REVIEW to ollama, openai, or gemini. External automatic review also requires KIESIS_ALLOW_EXTERNAL_REVIEW=yes. This sends only the selected manuscript excerpts for the audit.

DOI lookup verifies public bibliographic metadata. Record claim verification against the literature reviewed. DOCX evidence uses paragraph and table references. PDF evidence uses pages. Excel formula caches remain visible alongside independently computed values.

## Verification

```powershell
.\.venv\Scripts\python.exe -m pytest -q -p no:cacheprovider
npm.cmd run build
npm.cmd run test:e2e
```

Browser tests use Microsoft Edge on Windows and import the thesis files and selected workbook into an isolated workspace. See [implementation progress](docs/IMPLEMENTATION.md).
