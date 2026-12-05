import re

from .dataset import evidence, issue


def find(passages, pattern):
    return [item for item in passages if re.search(pattern, item["text"], re.I)]


def audit_manuscript(file, inventory, lab, approved):
    if not file:
        return [], []
    passages = file["extraction"]["passages"]
    prose = [row for row in passages if row["kind"] != "table"]
    body = [row for row in prose if not re.search(r"^(references|bibliography|appendix)", row["section"], re.I)]
    appendix = [row for row in prose if re.search(r"^appendix", row["section"], re.I)]
    results = [row for row in prose if re.search(r"results and discussion", row["section"], re.I)]
    methods = [row for row in body if re.search(r"method|design|sampling|statistical|laboratory", row["section"], re.I)]
    early = [row for row in prose if row["id"] in {"p:1", "p:2", "p:3", "page:1"} or "abstract" in row["section"].lower()]
    findings = []
    evaluated = []
    sample_evidence = [item["evidence"][0] for item in inventory["samples"][:2] if item["evidence"]]

    def evaluate(code, title, selected, actual, action, objectives, severity="warning", decision=None, extra=()):
        evaluated.append(code)
        if selected:
            refs = [evidence(file, row["id"], row["section"] + " · " + row["id"]) for row in selected[:6]]
            findings.append(issue(code, title, severity, objectives, actual, action, refs + list(extra), decision=decision))

    actual_samples = len(inventory["samples"])
    proposed = find(body, r"\b66 (?:pork |meat |biological )?samples\b")
    old_results = find(results or body, r"\bn\s*=\s*22|\b22 (?:pork |meat )?samples")
    old_appendix = find(appendix or prose, r"\b22 samples\s*[×x]")
    if actual_samples:
        evaluate("MAN-001", "Sampling totals conflict", old_results + old_appendix + proposed if old_results or old_appendix else [],
                 f"{'66 in the proposal, ' if proposed else ''}22 in the results outline or appendices, and {actual_samples} recorded.",
                 "Update results and appendices to documented conduct. Label the original plan as historical.",
                 [1, 2, 3, 4], "critical", extra=sample_evidence)
        outdated_scope = [row for row in body if not re.search(r"\boriginally\b|\bplanned\b|\bproposed\b|\bhistorical\b", row["text"], re.I)]
        for code, title, pattern, actual in (
            ("MAN-002", "Stall count needs alignment", r"\b11 (?:selected |talipapa |retail pork |roadside pork )*stalls\b", inventory["stalls"]),
            ("MAN-003", "Sampling rounds need alignment", r"\bthree (?:sampling )?rounds\b|\b3 (?:sampling )?rounds\b", PROFILE_ROUNDS),
            ("MAN-004", "Barangay scope needs alignment", r"\bfive (?:selected )?(?:urban )?barangays\b|\b5 barangays\b", len(inventory["barangays"])),
        ):
            evaluate(code, title, find(outdated_scope, pattern), f"The proposal describes a larger scope. Actual count: {actual}.",
                     "Describe actual scope and record deviations with supporting evidence.", [1, 2, 3, 4], "major", extra=sample_evidence)
    independent = find(early or body, r"independent(?:[- ]samples?)?\s+t[- ]test")
    paired = find(body, r"\bpaired(?:[- ]samples?)?\s+t[- ]test")
    evaluate("MAN-005", "Statistical descriptions conflict", independent + paired if independent and paired else independent,
             "The manuscript describes independent-samples inference and may also specify pairing.",
             "Align the abstract and analysis sections with matched stalls and the approved statistical plan.", [3], "critical")
    sensory = find(body, r"\borganoleptic\b|\bsensory\b")
    dedicated = find(methods, r"(?:organoleptic|sensory).{0,100}(?:was|were).{0,180}(?:muscle color|fat color|odor|assessor|trained|blind)")
    evaluate("MAN-006", "Organoleptic methodology is missing", sensory if not dedicated else [],
             "Sensory assessments are referenced without a sufficiently documented method.",
             "Document the actual sensory assessment procedure, timing, assessor and interpretation.", [2], "major")
    pca_range_a = find(body, r"\b15\s*(?:–|—|-|to)\s*300\b")
    pca_range_b = find(prose, r"\b25\s*(?:–|—|-|to)\s*250\b")
    evaluate("MAN-007", "PCA countability criteria differ", pca_range_a + pca_range_b if pca_range_a and (pca_range_b or lab["results"]) else [],
             "Source passages or worksheet selections show conflicting PCA ranges.",
             "Align the manuscript with documented laboratory criteria.", [2, 3, 4], "major")
    vol_a, vol_b = find(body, r"\b20\s*mL\b"), find(appendix or prose, r"\b15\s*mL\b")
    evaluate("MAN-008", "Agar volume descriptions differ", vol_a + vol_b if vol_a and vol_b else [],
             "Different volume descriptions appear in the methods and appendices.",
             "Confirm the actual laboratory record and revise both passages consistently.", [2], "major")
    iso, temp = find(body, r"ISO\s*4833[-–]1"), find(methods or body, r"37\s*°?\s*C")
    evaluate("MAN-009", "Standard applicability needs verification", iso + temp if iso and temp else [],
             "The manuscript cites ISO 4833-1 and describes a laboratory condition that warrants review.",
             "Check the cited edition and document the actual method or deviation.", [2], decision="method-description")
    evaluate("MAN-010", "Pathogen identification claim needs evidence",
             find(early + results, r"\b(?:identified|confirmed|detected|isolated)\s+(?:pathogens|(?:escherichia|salmonella|staphylococcus)\b)"),
             "A study-level claim suggests identification of a specific organism.",
             "Review supporting confirmation evidence and use measured endpoint terminology.", [2, 3])
    item_texts = find(methods, r"free from (?:visible )?(?:cuts|wounds)|no visible cuts")
    labels = [re.sub(r"^\s*\d+[.)]\s*", "", row["text"]).casefold() for row in item_texts]
    evaluate("MAN-011", "Sanitary checklist wording is duplicated", item_texts if len(labels) != len(set(labels)) else [],
             "Checklist wording repeats within the methods.",
             "Compare the field instrument with the numbered method items.", [1, 4])
    sensory_bins = find(appendix or prose, r"\b(?:5\s*[-–]\s*6|8\s*[-–]\s*11)\b")
    covers_seven = find(appendix or prose, r"\b(?:5|6|7)\s*[-–]\s*7\b|\b7\s*[-–]\s*(?:8|11)\b|\bscore (?:of )?7\b")
    evaluate("MAN-012", "Organoleptic score 7 is unclassified", sensory_bins if not covers_seven else [],
             "The written category rubric leaves a gap for score 7.",
             "Record a justified category for score 7, then update the instrument description.", [2], decision="sensory-seven")
    evaluate("MAN-013", "Display duration claim exceeds measured variables",
             find(early + results, r"(?:relationship|effect|impact|association).{0,45}(?:display (?:time|duration))"),
             "Analysis compares selling periods matched by stall. Exact display duration is unmeasured.",
             "Describe the observed time-of-sale comparison and acknowledge unknown batch and restocking information.", [2, 3], "major")
    result_tables = [row for row in passages if row["kind"] == "table" and row.get("rows") and
                     re.search(r"\bmean\b|p.value|\bpercent\b", row["text"], re.I)]
    empty_tables = [row for row in result_tables if any(sum(bool(cell.strip()) for cell in entry) <= 1 for entry in row["rows"][1:])]
    evaluate("MAN-014", "Results tables are unpopulated", empty_tables,
             f"{len(empty_tables)} results table shells have empty result cells.",
             "Populate the relevant tables from a current, approved analysis.", [1, 2, 3, 4])
    conclusion = [row for row in prose if re.match(r"^(conclusion|recommendations)", row["section"], re.I) and row["kind"] == "paragraph"]
    evaluate("MAN-015", "Conclusion and recommendations are incomplete", [prose[-1]] if prose and len(conclusion) < 2 else [],
             "Dedicated conclusions and recommendations need substantive content.",
             "Draft one source-supported answer per objective after results approval.", [1, 2, 3, 4])
    evaluate("MAN-016", "Proposal tense remains in study sections",
             find(early + methods, r"\bwill be (?:collect|select|sample|analys|analyz|purchas|comput|employ)"),
             "Study sections still describe intended rather than documented conduct.",
             "Revise tense together with verified descriptions of what occurred.", [1, 2, 3, 4])
    evaluate("MAN-018", "Food safety claim needs qualified evidence",
             find(early + results, r"(?:\b(?:safe|unsafe) for consumption\b|\bfit for human consumption\b)"),
             "A safety conclusion needs evidence beyond the measured indicator counts.",
             "Describe observed endpoints and applicable limits of interpretation.", [2, 3])
    fixed_dates = find(methods or body, r"\b(?:August|September|October)\s+\d{1,2}(?:\s*,\s*20\d\d)?\b")
    if inventory["dates"]:
        evaluate("MAN-019", "Sampling dates need verification", fixed_dates or find(early, r"\bseparate sampling days\b"),
                 "The workbook has recorded field dates. Exact collection timestamps require confirmation.",
                 "Cross-check the actual collection dates and times against field records.", [1, 2], decision="sampling-dates",
                 extra=sample_evidence)
    evaluate("MAN-020", "Appendix plate totals reflect the old sample count", old_appendix,
             "The plate appendix calculations use 22 samples.",
             "Update the appendices after scope and laboratory inventory approval.", [2, 3], extra=sample_evidence)
    return findings, evaluated


PROFILE_ROUNDS = 1
