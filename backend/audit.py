from .analysis import analysis
from .assistant import semantic_audit
from .dataset import check_consolidated_values, collect, issue, sample_inventory
from .laboratory import laboratory
from .manuscript import audit_manuscript
from .profile import PROFILE
from .references import references
from .roadmap import alignment, build_roadmap


def latest_approved(decisions):
    current = {}
    for decision in decisions:
        if decision["state"] == "approved":
            current[decision["kind"], decision["target"]] = decision
        elif decision["state"] == "revoked":
            current.pop((decision["kind"], decision["target"]), None)
    return current


def audit_workspace(files, decisions, progress, previous):
    approved = latest_approved(decisions)
    progress("Extracting research facts")
    document = next((file for file in files if file["role"] == "manuscript"), None)
    progress("Checking datasets")
    plates, field, selections, sheets, issues = collect(files, approved)
    inventory = sample_inventory(plates, field)
    progress("Reconciling laboratory records")
    lab = laboratory(plates, selections, inventory, approved)
    issues.extend(lab.pop("findings"))
    issues.extend(check_consolidated_values(files, lab["results"]))
    progress("Checking manuscript alignment")
    manuscript, evaluated = audit_manuscript(document, inventory, lab, approved)
    issues.extend(manuscript)
    progress("Checking references")
    literature = references(document, approved)
    issues.extend(literature.pop("findings"))
    if document:
        evaluated.append("MAN-017")
    if not document:
        issues.append(issue("SRC-001", "Import the active thesis manuscript", "critical", [1, 2, 3, 4],
                            "The audit has no active manuscript.", "Upload the current thesis DOCX or PDF."))
    if not plates:
        issues.append(issue("SRC-002", "Import source workbooks", "critical", [1, 2, 3, 4],
                            "The audit has no recognized plate records.", "Upload a KIESIS dataset workbook."))
    if inventory["samples"] and not approved.get(("scientific", "study-scope")):
        issues.append(issue("SCOPE-001", "Document the sampling deviation", "major", [1, 2, 3, 4],
                            "The researcher confirmed one round and reported two closed stalls. The third exclusion needs documentation.",
                            "Record the reason for the third exclusion and document the actual study scope.",
                            inventory["samples"][0]["evidence"], decision="study-scope"))
    for scope, have, expected in (("samples", len(inventory["samples"]), 16), ("pairs", inventory["pairs"], 8),
                                  ("sanitary records", len(field["sanitary"]), 64), ("environment observations", len(field["environment"]), 96)):
        if plates and have != expected:
            issues.append(issue(f"DATA-COVERAGE:{scope}", f"Check {scope} coverage", "warning", [1, 2, 3, 4],
                                f"Recorded {have}. Confirmed baseline expects {expected}.",
                                "Reconcile source records or record a documented study deviation."))
    previous_issues = {item["id"]: item for item in previous.get("issues", [])}
    current_keys = {item["id"] for item in issues}
    for item in issues:
        old = previous_issues.get(item["id"])
        if old and old["status"] in {"resolved", "reopened"}:
            item["status"] = "reopened"
    for key, old in previous_issues.items():
        if key not in current_keys and (key in evaluated or key.startswith(("LAB-", "DATA-PLATE:", "CFU-")) and plates):
            issues.append(old | {"status": "resolved"})
    progress("Computing preliminary statistics")
    statistics = analysis(inventory, field, lab, issues, approved, sheets)
    historical = [{"id": file["id"], "name": file["name"], "group": file["report_group"]}
                  for file in files if file["role"] == "historical audit"]
    snapshot = {
        "scope": inventory | {"rounds": PROFILE["baseline"]["rounds"], "rounds_status": "Researcher confirmed"},
        "files": [{"id": file["id"], "name": file["name"], "sha": file["sha"], "role": file["role"]} for file in files],
        "manuscript": document["id"] if document else None,
        "sheets": sheets, "plates": plates, "field": field, "laboratory": lab, "issues": issues, "statistics": statistics,
        "literature": literature,
        "semantic": semantic_audit(document, progress),
        "historical": {"source_files": historical, "score": PROFILE["baseline"]["historical_readiness"],
                       "report_count": len({file["group"] for file in historical})},
    }
    progress("Building research roadmap")
    snapshot["alignment"] = alignment(snapshot, approved)
    snapshot["roadmap"] = build_roadmap(snapshot, approved, decisions)
    return snapshot
