# KIESIS project baseline (historical; refresh against actual files)

## Identity
Researcher: Kimberlee P. Santos. College of Veterinary Medicine, Pampanga State Agricultural University.
Title: Comparative Analysis of Bacterial Contamination in Retail Pork According to the Time of Sale in Selected Urban Barangays of Magalang, Pampanga.

## Sources
- `eto muna(1).docx` (alias `eto muna.docx`): proposal, 65 pages in original rendered version. Do not assume revisions retain page numbers.
- `SANTOS, K. Thesis Alignment Scan.docx` and `.pdf`: alternate formats of historical audit, not independent laboratory evidence.
- `bacterial_counts_CFU_editable (1).xlsx`, `Book1_consolidated (1).xlsx`, `Thesis_Consolidated_with_CFU (1).xlsx`: overlapping data sources. Inspect all, establish lineage, deduplicate by observation key, and surface conflicts. Never assume latest filename is authoritative.
- Optional: `Thesis_Dataset_Validation_Workbook.xlsx` and prior audit versions, if present. Derived tools, not original records.

## Scope
Researcher-confirmed: 8 stalls, 1 sampling round, 2 distinct meat samples per stall (AM and PM), 16 samples, 8 matched stall pairs. Current workbook shows San Agustin 4, San Pablo 1, San Nicolas II 2, Sta. Cruz 1; San Nicolas I 0. Proposed methods p39: 11 stalls, 5 barangays, 3 rounds, 66 samples. Results outline p46 and appendices pp64–65: 22 samples. Two stalls reportedly closed; third exclusion and deviation explanation pending. Dates historically recorded Aug 13, 15, 17, 21 2026; verify. Samples not necessarily same slaughter batch; display duration and restocking not measured. Compare time of sale, not causal growth over time.

## Objectives
1. Assess sanitary practices and environmental conditions.
2. Original combines organoleptic examination with TPC and coliform enumeration as contamination measures. Proposed correction: assess organoleptic quality separately and determine bacterial load via TPC and presumptive coliform enumeration; requires approval.
3. Compare bacterial loads between selling periods.
4. Evaluate association of sanitary compliance and bacterial contamination.

## Laboratory baseline
Reported: PCA 144, MCA 144, controls 32, total 320; reported controls zero growth. Four controls per meat sample conflicts with 32 (16×4=64). Recorded sample plates: PCA 128, MCA 128, total 256 (16 samples × 2 media × 4 dilution levels × 2 replicates). 64 difference only if reported categories mutually exclusive. Clarify if controls included, allocation and extra plates. No manufactured rows or assumed zeros. Historical plate QC: 144 countable, 62 numerical outside range, 40 TNTC, 10 TFTC. Recompute from current file and criteria.
PCA range methods 15–300 vs appendix/workbook 25–250; MCA range 15–150. PCA agar volume methods 20 mL vs appendix 15 mL; ISO 4833-1 cited with 37°C documented vs 30°C standard title; verify actual method, do not retroactively revise facts. Formula in workbook N=ΣC/[(n1+0.1n2)×d], applicability and plated volume/dilution basis pending approval. No specific pathogens confirmed. Use presumptive coliform terminology absent confirmatory evidence. No legal safety verdict from TPC alone.
Stall 1 AM PCA: 10^-3 192/152; 10^-4 188/134, screening flag. Historical screening: 22/26 selected adjacent dilution pairs had less than twofold decrease; recompute with explicit eligibility/threshold, not rejection rule. Stall 4 PM MCA: TNTC/TNTC at 10^-1; 247/249, 225/231, 205/210 at subsequent recorded levels. Above range under current criteria; not zero, no invented estimate. Some MCA > PCA; review, not automatic invalidity.

## Instruments
Organoleptic: muscle color, fat color, fiber, consistency, odor; each 1–3, total 5–15. Historical categories fresh 12–15, borderline 8–11, spoiled 5–6, score 7 undefined. Do not assign arbitrary category. Missing dedicated methodology. Sanitary: one checklist per stall, 8 binary items: handwashing, gloves, hands free from cuts, hygiene between money and meat, protected display, waste management, visible equipment cleanliness, separation of raw pork. Duplicate item 3/4 in manuscript p44; Appendix 4 supports actual item 4. Classification thresholds pending. Environmental: temperature, humidity, flies, direct sunlight, overhead cover, roadside exposure, date/time; by sample period. Missing exact times and mixed representations; verify.

## Statistics
Historical recommendation (approval pending): descriptive stats; Shapiro–Wilk on paired log differences + Q–Q; paired t-test if justified; Wilcoxon signed-rank sensitivity (assumptions/ties/zeros explicit); exploratory stall-level Spearman, permutation inference if justified; effect sizes, CIs, multiplicity plan. No treating technical plates as independent. Baseline 8 numerical TPC pairs, 7 complete MCA pairs; missing MCA is informative above-range, complete-case provisional only. Predefine stall-level aggregation and censoring handling. Shared sampling dates may affect independence. Historical t/p fixtures: TPC 2.918/0.0224; MCA 2.955/0.0255. Never hardcode as current. Do not choose test by p-value.

## Historical audit and output
57/100 heuristic (12/15 title/objectives; 10/15 literature; 9/15 sampling; 9/20 lab; 7/15 stats; 7/10 instruments; 3/10 results). Not validated or institutional grade. Critical lab blockers override progress. Original results outline: Table 1 sanitary/environment, Table 2 organoleptic, Table 3 TPC, Table 4 presumptive coliform, Table 5 paired comparisons, Table 6 Spearman. Finalize only on approved data and plan.

## Design defaults
Single project. Seven nav items: Overview, Roadmap, Manuscript, Dataset, Statistics, Ask KIESIS, Workspace. Lexend, muted forest green #356B52, background #F7F8F6, surface #FFFFFF, ink #1C2420, secondary #65706A, border #E2E7E3. Light/dark; no decorative clutter. Times New Roman 12 pt monochrome exports, plain tables, no decorative headers/footers. React/TypeScript/Vite/Tailwind, FastAPI/Python/SQLite local-first; choices are defaults, adapt existing repo. AI optional, deterministic operations offline.
