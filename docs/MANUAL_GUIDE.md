# KIESIS Manual Startup and Research Guide

This guide covers starting KIESIS on Windows and using it manually, without depending on Gemini or another AI provider. KIESIS is a local workspace for one thesis. Its checks and calculations can run offline after setup.

## 1. Start KIESIS

### First-time setup

Install Python 3.14, `uv`, and Node.js 22 or later. Open PowerShell in the KIESIS project folder and run:

```powershell
.\Start-KIESIS.ps1 -Setup
```

Setup creates or uses the project Python environment, installs dependencies, and builds the interface. It requires internet access to download packages.

### Normal launch

In PowerShell, from the project folder:

```powershell
.\Start-KIESIS.ps1
```

Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/). Keep the PowerShell window open while using KIESIS. Press **Ctrl+C** in that window to stop the server.

If port 8765 is already in use, start KIESIS on another port:

```powershell
.\Start-KIESIS.ps1 -Port 8766
```

Then open `http://127.0.0.1:8766/`. Use `-NoBrowser` if you want to open the address yourself:

```powershell
.\Start-KIESIS.ps1 -NoBrowser
```

KIESIS is configured for local access. Do not expose its port to the public internet.

## 2. Keep the work private and recoverable

- Imported files and workspace records are stored locally under `data/` by default. Keep the thesis, workbooks, and backups private.
- Create a workspace backup before major imports, corrections, or approvals. Store a copy somewhere separate from the project folder.
- Do not commit source documents, workbooks, database files, backups, or `.env` files to version control.
- The original source files are evidence. Review proposed corrections in KIESIS and save revised documents as new versions; do not overwrite originals.
- A new workbook is saved as a version. To change the analysis workbook, open **Workspace → Files** and choose **Use for analysis** on the intended version.

## 3. Start with the workspace

1. Select **Enter KIESIS** or **Open workspace**, then review the research profile.
2. Select **Get started → Import research materials**.
3. Use **Import thesis files and selected workbook** for the included starter materials, or choose files yourself and select their roles.
4. Import the active manuscript and relevant evidence. Keep the historical alignment scan identified as a historical audit, not as primary laboratory evidence.
5. Let the audit finish. On **Overview**, select **Continue task** to open the current next action.
6. Open each evidence link and verify the referenced paragraph, table, or workbook cell before recording a decision.

Use the main sections as follows:

| Section | Manual use |
| --- | --- |
| **Overview** | Read the current next task, why it matters, and the readiness indicators. |
| **Roadmap** | Review the eight phases, task prerequisites, blockers, and work that can proceed in parallel. |
| **Manuscript** | Read the DOCX, inspect passage annotations, compare versions, and review citations. The section list and count badges jump to annotated parts; **View original** hides preview marks. |
| **Dataset** | Inspect source workbook sheets, plate records, laboratory checks, field observations, and analysis-ready samples. Follow links back to source cells. |
| **Statistics** | Read readiness and assumptions before interpreting paired comparisons, figures, or tables. Results can remain preliminary. |
| **Ask KIESIS** | Optional screen and evidence help. You can also use Help for screen tips and the guided tour. |
| **Workspace** | Manage file versions, evidence, decisions, reports, and backups. |

## 4. Work through the research phases

The Roadmap shows live task status. A phase is not complete just because its tasks look plausible; complete the stated evidence and approval gates.

| Phase | Manual actions | Gate before moving downstream |
| --- | --- | --- |
| **1. Research alignment** | Compare the proposal with field records. Confirm the actual stalls, barangays, dates, sampling rounds, morning/afternoon pairing, exclusions, and reasons for deviations. Check that objectives match the variables and instruments. | Actual scope and deviations are documented from evidence and reviewed. |
| **2. Laboratory validation** | Reconcile plate inventories and controls against original lab records. Review dilution flags, countability rules, replicate records, and above-range outcomes. Use the actual lab protocol and logs. | Each observation is verified or has a documented, scientifically approved disposition. |
| **3. Dataset preparation** | Compare overlapping workbook versions, match records by observation keys, inspect conflicts, and follow source-cell links. Keep recorded values separate from any approved corrections. | One traceable analysis dataset is selected and explicitly approved. |
| **4. Statistical analysis** | Review the analysis plan, complete-pair counts, exclusions, assumptions, effect sizes, intervals, and sensitivity checks. Treat technical plates as measurements, not independent samples. | The plan and the current reproducible run are reviewed and approved. |
| **5. Manuscript revision** | Work through annotations by section. Check each highlighted passage against source evidence; verify citations against the original publication. Record revisions in a new manuscript version and rerun checks. | Actual methods and claims are supported, and unresolved findings remain visible. Literature and reference work can proceed while independent evidence is pending. |
| **6. Results and discussion** | Use only the current approved dataset and analysis. Check every table, number, interpretation, objective, and cited comparison against its source. State limitations and uncertainty. | Results address all objectives without unsupported or causal claims. |
| **7. Manuscript completion** | Complete conclusions, recommendations, abstract, appendices, references, formatting, and proofreading. Recheck consistency with the approved scope and results. | Final manuscript checks pass against the current evidence and versions. |
| **8. Final defense preparation** | Review remaining critical findings, prepare to explain methods and uncertainty, and review defense materials with the adviser/panel. | Required research decisions and adviser/institutional approvals are documented. Software readiness is not institutional approval. |

### Current evidence cautions

These are starting points for checking the current workspace, not final scientific conclusions:

- The current records show 16 meat samples from 8 stalls and 8 matched pairs; the manuscript also contains proposed or outlined totals that differ. Verify actual conduct before revising those claims.
- The recorded sample-plate inventory and reported laboratory totals do not yet reconcile. Do not assume the difference represents controls without supporting records.
- Some outcomes are incomplete or above range. Do not replace missing or above-range values with invented numbers or zeroes.
- Current statistics are provisional until laboratory records, the analysis dataset, and the statistical plan have documented approval.
- The historical alignment scan’s 57/100 score is a reviewer heuristic, not an institutional grade or current approval.

## 5. Use KIESIS without AI

No AI key is required to start the application or perform core audits, calculations, source search, reports, and backups. Use the offline evidence search and the displayed source links to answer questions manually. Treat any assistant response as guidance, not evidence or approval.

If you choose an external AI provider, review the consent prompt before each request; selected excerpts may be transmitted. Keep provider credentials in the private root `.env`, never in this guide, source code, or a committed file. The application must be restarted after changing provider settings.

## 6. A repeatable work session

1. Start KIESIS and wait for the latest file check to finish.
2. Check whether results are marked stale or preliminary.
3. Open the Roadmap’s current actionable task and its evidence.
4. Verify source records yourself; upload supporting evidence if the task requires it.
5. Record a correction, clarification, or approval only when you have the supporting facts and authority.
6. Let KIESIS recheck affected findings and dependent calculations. Confirm the new version and evidence links.
7. Create a backup after meaningful milestones.
8. Before producing final materials, confirm that required scientific and adviser approvals are current.

For setup details and verification commands, see [README.md](../README.md). For verified implementation status and known release limitations, see [IMPLEMENTATION.md](./IMPLEMENTATION.md).
