from collections import Counter

from .profile import PROFILE


PHASES = ["Research alignment", "Laboratory validation", "Dataset preparation", "Statistical analysis",
          "Manuscript revision", "Results and discussion", "Manuscript completion", "Final defense preparation"]


def build_roadmap(snapshot, approved, decisions):
    stats = snapshot["statistics"]
    issues = snapshot["issues"]
    manuscript = snapshot["manuscript"]
    open_issues = {row["id"]: row for row in issues if row["status"] != "resolved"}
    critical = [row for row in open_issues.values() if row["severity"] == "critical"]
    approved_science = lambda name: approved.get(("scientific", name))
    tasks = []
    registry = {}
    waiting = {}
    for decision in decisions:
        if decision["kind"] == "task" and decision["state"] in {"awaiting_evidence", "resumed", "approved"}:
            waiting[decision["target"]] = decision if decision["state"] == "awaiting_evidence" else None

    def put(key, phase, title, requirements=None, dependencies=(), complete=False, item=None, manual=False):
        blocked_by = [name for name in dependencies if registry[name]["status"] != "Verified"]
        approval = approved.get(("task", key))
        manual_done = (manual and approval and approval["value"].get("manuscript") == manuscript
                       and (phase < 6 or approval["value"].get("dataset") == stats["dataset_hash"]))
        paused = waiting.get(key)
        status = ("Blocked" if blocked_by else "Verified" if complete or manual_done else
                  "Awaiting evidence" if paused else "Actionable")
        row = {"id": key, "phase": phase, "title": title, "requirements": requirements, "dependencies": list(dependencies),
               "blocked_by": blocked_by, "status": status, "issue": item, "manual": manual,
               "waiting_reason": paused["note"] if paused and status == "Awaiting evidence" else None}
        tasks.append(row)
        registry[key] = row

    put("import", 1, "Import the current research sources", "Open the manuscript and recognized workbook records.",
        complete=bool(manuscript and snapshot["scope"]["samples"]))
    put("scope", 1, "Document actual sampling scope", "Record the excluded stall, dates, pairing, and reasons for deviations.",
        ["import"], bool(approved_science("study-scope")), open_issues.get("SCOPE-001"))
    laboratory_ids = []
    for key, title, requirements in [
        ("LAB-001", "Reconcile laboratory plate records", "Confirm control overlap and allocation with the laboratory sheets."),
        ("LAB-002", "Verify control records", "Record the controls and their observed growth from supporting evidence."),
        ("LAB-003", "Confirm the laboratory calculation basis", "Approve criteria and calculation basis with primary records."),
        ("CFU-002:S4/PM/MCA", "Document Stall 4 afternoon MCA handling", "Record how the above-range outcome will be reported."),
        ("LAB-005", "Review flagged dilution readings", "Record the scientific disposition of the flagged observations."),
    ]:
        item = open_issues.get(key)
        put(key, 2, title, requirements, ["import"], key not in open_issues and bool(snapshot["plates"]), item)
        laboratory_ids.append(key)
    put("lab-approval", 2, "Approve laboratory validation", "Evidence-backed review of current laboratory values and measurement limitations.",
        laboratory_ids, bool(stats["lab_approved"]))
    put("field", 3, "Review sensory, sanitary and environmental data", "Check instruments, field coverage, dates and interpretation.",
        ["import"], manual=True)
    put("dataset", 3, "Approve the analysis datasets", "Verify the source-linked sample and pair datasets.",
        ["lab-approval"], stats["data_approved"])
    put("plan", 4, "Approve the statistical plan", "Approve endpoints, missing-data handling, inference settings and rationale.",
        ["import"], stats["plan_approved"])
    put("statistics", 4, "Verify the approved statistical run", "Review assumptions, uncertainty and endpoints using current approved data.",
        ["dataset", "plan"], stats["status"] == "Approved")
    manuscript_ids = []
    for row in issues:
        if not row["id"].startswith("MAN-"):
            continue
        name = "review-" + row["id"]
        put(name, 5, row["title"], row["action"], ["import"], row["status"] == "resolved", row)
        manuscript_ids.append(name)
    put("rrl", 5, "Review literature coverage and claim support", "Verify relevant sources, the local gap, and the match between references and claims.",
        ["import"], manual=True)
    put("discussion", 6, "Review results and discussion for all four objectives", "Generate six tables and confirm interpretations against the approved run.",
        ["statistics", "rrl"], manual=True)
    put("manuscript-final", 7, "Complete and proofread the final manuscript", "Review conclusions, recommendations, appendices and manuscript formatting.",
        ["scope", "discussion", *manuscript_ids], manual=True)
    put("defense-package", 8, "Review the defense package", "Review methods rationale, results, limitations, panel questions, and slide outline.",
        ["manuscript-final"], manual=True)
    put("final-audit", 8, "Verify the final defense checklist", "Complete the current review and address all critical findings.",
        ["defense-package"], False, manual=True)
    counts = Counter(task["status"] for task in tasks)
    actionable = [task for task in tasks if task["status"] == "Actionable"]
    def ranking(task):
        issue = task["issue"]
        return (task["id"] != "LAB-001",
                {"critical": 0, "major": 1, "warning": 2}.get(issue["severity"] if issue else "", 3),
                -sum(task["id"] in child["dependencies"] for child in tasks), task["phase"], task["id"])
    actionable.sort(key=ranking)
    if any(task["phase"] == 2 and task["status"] == "Awaiting evidence" for task in tasks):
        actionable.sort(key=lambda task: task["phase"] == 2)
    phases = [{"name": name, "number": number, "verified": sum(task["status"] == "Verified" for task in tasks if task["phase"] == number),
               "total": sum(task["phase"] == number for task in tasks)} for number, name in enumerate(PHASES, 1)]
    return {"tasks": tasks, "phases": phases, "next": actionable[0]["id"] if actionable else None,
            "verified": counts["Verified"], "blocked": counts["Blocked"] + counts["Awaiting evidence"], "total": len(tasks),
            "critical": len(critical), "defense_ready": not critical and counts["Verified"] == len(tasks),
            "adviser_approval": bool(approved.get(("adviser", "defense approval")))}


def alignment(snapshot, approved):
    stats = snapshot["statistics"]
    field = snapshot["field"]
    evidence_sets = [
        [ref for row in field["sanitary"][:1] + field["environment"][:1] for ref in row["evidence"][:2]],
        [ref for row in field["sensory"][:1] for ref in row["evidence"][:2]],
        [ref for row in snapshot["scope"]["samples"][:2] for ref in row["evidence"]],
        [ref for row in field["sanitary"][:1] for ref in row["evidence"]],
    ]
    types = [
        ("Stall practices and environment", "Binary checklist and field observations", "Stall-level and period descriptives"),
        ("Sensory scores, TPC and presumptive coliform", "Sensory rubric and recorded plate counts", "Distributions and log₁₀ CFU/g summaries"),
        ("Morning vs afternoon microbial load", "Matched stall samples", "Paired t-test with signed-rank sensitivity"),
        ("Sanitary score and bacterial load", "One checklist per stall", "Exploratory stall-level Spearman"),
    ]
    result = []
    for i, (variables, instruments, method) in enumerate(types, 1):
        related = [item for item in snapshot["issues"] if i in item["objectives"] and item["status"] != "resolved"]
        result.append({"objective": i, "title": PROFILE["proposed_objective_2"] if i == 2 and approved.get(("scientific", "objective-two"))
                       else PROFILE["objectives"][i-1], "variables": variables, "instrument": instruments,
                       "data": "Recorded" if evidence_sets[i-1] else "Missing", "method": method,
                       "results": stats["status"] if stats["samples"] else "Unavailable",
                       "discussion": "Review pending", "conclusion": "Review pending",
                       "status": "Blocked" if any(item["severity"] == "critical" for item in related) else
                       "Partial" if related or stats["status"] != "Approved" else "Review pending",
                       "evidence": evidence_sets[i-1]})
    return result
