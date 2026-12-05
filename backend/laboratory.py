from collections import Counter, defaultdict
from math import isclose, log10
from statistics import mean

from .dataset import issue
from .profile import PROFILE


WORKBOOK_LIMITS = {"PCA": [25, 250], "MCA": [15, 150]}
METHOD_LIMITS = WORKBOOK_LIMITS | {"PCA": [15, 300]}


def classify(observed, minimum, maximum):
    if observed in {"TNTC", "TFTC"}:
        return observed
    if observed is None:
        return "Unresolved"
    if observed < minimum:
        return "Below range"
    if observed > maximum:
        return "Above range"
    return "Countable"


def laboratory(plates, selections, inventory, approved):
    baseline = PROFILE["baseline"]
    method = approved.get(("scientific", "lab-policy"))
    limits = {m: method["value"][m] for m in WORKBOOK_LIMITS} if method else WORKBOOK_LIMITS
    volume = method["value"]["volume_ml"] if method else 1.0
    selected_controls = [entry for (kind, _), entry in approved.items() if kind == "control"]
    controls = [entry["value"] | {"id": entry["target"], "evidence": entry["evidence"]} for entry in selected_controls]
    reconciliation = approved.get(("scientific", "plate-inventory"))
    control_counts = Counter(row["medium"] for row in controls)
    observed = {medium: inventory["plates"].get(medium, 0) for medium in limits}
    findings = []
    anchors = [plate["evidence"][0] for plate in plates[:2] if plate["evidence"]]
    if plates and not reconciliation:
        findings.append(issue("LAB-001", "Reconcile laboratory plate records", "critical", [2, 3, 4],
                              f"The selected workbook records {len(plates)} sample plates. The reported total is {baseline['reported_total']}.",
                              "Document control overlap and allocation, explain the difference, and attach inventory evidence.",
                              anchors, decision="plate-inventory"))
    if plates and len(controls) != baseline["reported_controls"] and not approved.get(("scientific", "controls")):
        findings.append(issue("LAB-002", "Check the control plate records", "critical", [2, 3, 4],
                              f"The study reports zero growth on {baseline['reported_controls']} control plates. "
                              f"KIESIS has documentation for {len(controls)} of those controls.",
                              "Add documented control results or record an evidence-backed disposition of unavailable controls.",
                              anchors, decision="controls"))
    if plates and not method:
        findings.append(issue("LAB-003", "Approve laboratory calculation criteria", "critical", [2, 3, 4],
                              "The manuscript and workbook use different PCA criteria. Calculation basis awaits verification.",
                              "Record the evidenced countability, volume and dilution basis in the laboratory decision.",
                              anchors, decision="lab-policy"))
    if inventory["missing_plates"]:
        findings.append(issue("LAB-004", "Recorded plate combinations are incomplete", "critical", [2, 3, 4],
                              f"{len(inventory['missing_plates'])} expected combinations are absent.",
                              "Check the original plate sheets and supply a corrected workbook.", anchors))
    by_sample = defaultdict(list)
    scenario = {"Workbook criteria": Counter(), "Manuscript criteria": Counter()}
    for plate in plates:
        medium = plate["medium"]
        plate["classification"] = classify(plate["count"], *limits[medium])
        scenario["Workbook criteria"][classify(plate["count"], *WORKBOOK_LIMITS[medium])] += 1
        scenario["Manuscript criteria"][classify(plate["count"], *METHOD_LIMITS[medium])] += 1
        by_sample[(plate["stall"], plate["period"], medium)].append(plate)
    results = []
    dilution_checks = []
    replicate_flags = []
    for key, records in sorted(by_sample.items()):
        stall, period, medium = key
        result_id = f"S{stall}/{period}/{medium}"
        source_rows = selections.get(key, [])
        selection_set = {tuple(entry["selection"]) for entry in source_rows}
        selected = next(iter(selection_set)) if len(selection_set) == 1 else (None, None)
        first, second = selected
        selected_rows = [[row for row in records if row["dilution"] == dilution and row["classification"] == "Countable"]
                         for dilution in selected]
        if len(selection_set) > 1:
            findings.append(issue("LAB-SELECTION:" + result_id, "Conflicting dilution selections", "critical", [2, 3, 4],
                                  f"{result_id} has multiple recorded plate selections.",
                                  "Reconcile selection cells against the approved protocol and supply revised selections.",
                                  [ref for entry in source_rows for ref in entry["evidence"]][:6]))
        valid_selection = first and (second is None or (second == first + 1 and selected_rows[1]))
        estimate = total = denominator = None
        selected_plates = selected_rows[0] + selected_rows[1] if valid_selection else []
        if valid_selection and selected_rows[0] and not any(row["state"] in {"Conflict", "Missing"} and row["dilution"] in selected for row in records):
            total = sum(row["count"] for row in selected_plates)
            denominator = (len(selected_rows[0]) + 0.1 * len(selected_rows[1])) * (10 ** -first) * volume
            estimate = total / denominator
        states = {row["classification"] for row in records}
        expected_levels = {(rep, dilution) for rep in (1, 2) for dilution in range(1, 5)}
        complete = expected_levels <= {(row["replicate"], row["dilution"]) for row in records}
        status = ("Quantified" if estimate is not None and estimate > 0 else
                  "Above range" if complete and states <= {"Above range", "TNTC"} else
                  "Below range" if complete and (states <= {"Below range", "TFTC"} or estimate == 0) else
                  "Unresolved")
        refs = [row["evidence"][0] for row in records if row["evidence"]]
        previous = [entry["cached"] for entry in source_rows if isinstance(entry["cached"], (float, int))]
        difference = estimate - previous[0] if estimate is not None and previous else None
        mismatch = estimate is not None and any(not isclose(value, estimate, rel_tol=1e-8, abs_tol=1e-7) for value in previous)
        results.append({"id": result_id, "stall": stall, "sample": records[0]["sample"], "period": period,
                        "medium": medium, "selection": list(selected), "selected_plates": [row["id"] for row in selected_plates],
                        "criteria": limits[medium], "policy": method["id"] if method else "workbook-reconstruction-v1",
                        "formula": "Weighted adjacent dilutions v1", "sum": total, "denominator": denominator,
                        "recorded": previous[0] if previous else None, "value": estimate if status == "Quantified" else None,
                        "difference": difference, "log": log10(estimate) if status == "Quantified" else None,
                        "status": status, "verification": "Pending laboratory approval", "evidence": refs,
                        "workbook_evidence": [ref for entry in source_rows for ref in entry["evidence"]][:12]})
        if mismatch:
            findings.append(issue("CFU-001:" + result_id, "Recomputed CFU differs from workbook values", "warning", [2, 3, 4],
                                  f"{result_id} recomputes to {estimate:.6g} under the displayed criteria.",
                                  "Review cached workbook results and the documented calculation basis.", refs))
        if status in {"Above range", "Below range", "Unresolved"}:
            ruling = approved.get(("scientific", "above-range-mca")) if result_id == "S4/PM/MCA" and status == "Above range" else None
            if ruling is None:
                outcome = "total plate count" if medium == "PCA" else "presumptive coliform count"
                selling_period = "morning" if period == "AM" else "afternoon"
                findings.append(issue("CFU-002:" + result_id, f"Stall {stall} {selling_period} {outcome} needs review", "critical", [2, 3, 4],
                                      f"There is no numerical estimate for this sample. The result is {status.lower()} under the current counting rules.",
                                      "Verify the plate evidence and document handling of this unquantified outcome.", refs,
                                      decision="above-range-mca" if result_id == "S4/PM/MCA" else None))
        if valid_selection and second is not None and all(selected_rows):
            early, late = (mean(row["count"] for row in group) for group in selected_rows)
            dilution_checks.append({"id": result_id, "first": first, "second": second, "first_mean": early, "second_mean": late,
                                    "flag": early < 2 * late,
                                    "evidence": [row["evidence"][0] for row in selected_plates if row["evidence"]]})
        for dilution in {row["dilution"] for row in records}:
            numeric = [row for row in records if row["dilution"] == dilution and isinstance(row["count"], int)]
            if len(numeric) == 2 and max(row["count"] for row in numeric) > 2 * min(row["count"] for row in numeric):
                replicate_flags.append({"id": f"{result_id}/D{dilution}", "counts": [row["count"] for row in numeric],
                                        "evidence": [row["evidence"][0] for row in numeric if row["evidence"]]})
    flagged = [row for row in dilution_checks if row["flag"]]
    if flagged and not approved.get(("scientific", "dilution-review")):
        findings.append(issue("LAB-005", "Review adjacent-dilution screening flags", "warning", [2, 3],
                              f"{len(flagged)} of {len(dilution_checks)} selected adjacent pairs declined less than twofold.",
                              "Review original readings and record the scientific disposition. This is a screening criterion.",
                              [ref for row in flagged[:3] for ref in row["evidence"]], decision="dilution-review"))
    joined = {(row["stall"], row["period"], row["medium"]): row for row in results}
    comparisons = []
    for row in results:
        if row["medium"] == "MCA" and row["value"] is not None:
            peer = joined.get((row["stall"], row["period"], "PCA"))
            if peer and peer["value"] is not None and row["value"] > peer["value"]:
                comparisons.append({"sample": row["sample"], "PCA": peer["value"], "MCA": row["value"],
                                    "evidence": row["evidence"][:2] + peer["evidence"][:2]})
    return {
        "inventory": {"recorded": observed | {"controls": len(controls), "total": len(plates) + len(controls)},
                      "reported": {"PCA": baseline["reported_pca"], "MCA": baseline["reported_mca"],
                                   "controls": baseline["reported_controls"], "total": baseline["reported_total"]},
                      "conditional_gap": baseline["reported_total"] - len(plates) - len(controls),
                      "overlap_gap": baseline["reported_pca"] + baseline["reported_mca"] - len(plates) - len(controls),
                      "controls_per_medium": dict(control_counts), "reconciliation": reconciliation,
                      "reported_growth": baseline["reported_control_growth"]},
        "controls": controls, "criteria": limits, "criteria_status": "Approved" if method else "Provisional",
        "scenarios": {name: dict(values) for name, values in scenario.items()}, "results": results,
        "dilution_checks": dilution_checks, "replicate_flags": replicate_flags, "medium_flags": comparisons,
        "findings": findings,
    }
