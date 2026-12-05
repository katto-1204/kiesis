# KIESIS project-scoped agent skills
Ten installable Agent Skills for the single KIESIS thesis project. These are development and research workflow instructions, not a working KIESIS application or a replacement for statistical/laboratory review. No private source files are bundled. Place the six original materials in a private project folder accessible to the coding agent (e.g. `project_context/`), excluded from public Git. Do not upload to external AI services without authorization.

## Install
Extract this ZIP, then run from a terminal:

```sh
python /path/to/kiesis-skills-pack/install.py --project /path/to/kiesis --agent codex
```

For Claude Code, use `--agent claude`. For both use `--agent both`. On Windows use quoted paths and `py` if needed. Installer copies skills into the target repository only (`.agents/skills/` for Codex, `.claude/skills/` for Claude Code); it refuses conflicting existing skill folders, does not overwrite, and skips identical folders. Alternatively copy the ten folders under `skills/` into the correct project directory. Start a new coding-agent session in the KIESIS repository. Use `AGENTS.append.md` as an optional snippet to merge into existing `AGENTS.md` or `CLAUDE.md`, never blindly overwrite.

## Start
Codex: `$kiesis-core Inspect all six source files and existing repo. Build KIESIS in phases using specialist skills. Start with the import and audit pipeline; report actual tests.`

Claude Code: `/kiesis-core Inspect all six source files and existing repo. Build KIESIS in phases using specialist skills.`

Other Agent Skills-compatible agents: copy each folder to the project's documented skills location and invoke by name. Exact loading mechanism varies. These instructions have not been tested inside a live coding-agent installation.

## Skills
- `kiesis-core`: routing, project baseline and shared integrity rules.
- `kiesis-manuscript-audit`: objective alignment, paper checks, revision proposals.
- `kiesis-dataset-validation`: import, cross-workbook conflicts, normalization, field instruments.
- `kiesis-laboratory-qc`: inventory, controls, QC flags, CFU arithmetic and review gates.
- `kiesis-statistics`: actual statistical calculations, assumptions, censoring, charts.
- `kiesis-roadmap`: guided eight-phase plan, tasks, dependencies, readiness.
- `kiesis-literature-review`: RRL, citations, metadata and claim verification.
- `kiesis-ui-ux`: complete UI design and workflows.
- `kiesis-research-reports`: tables, drafts, academic exports, defense prep.
- `kiesis-engineering`: architecture, automatic audits, API, tests, security.

Install all together: specialist skills refer to the core skill's project baseline. Baseline values are historical and must be independently rechecked. No actual application backend, full audit, or live statistical computation is supplied by installing this pack alone.
