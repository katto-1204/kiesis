from collections import Counter, defaultdict
from hashlib import sha256
from itertools import permutations
from math import isfinite

import numpy as np
import scipy
from scipy import stats

from .dataset import sample_key
from .store import dumps


PROVISIONAL_PLAN = {
    "alpha": 0.05, "multiplicity": "holm", "endpoints": ["PCA", "MCA"],
    "correlation_aggregation": "matched log mean", "unquantified": "complete pairs with separate disclosure",
    "test": "paired t-test with signed-rank sensitivity", "contrast": "PM minus AM",
}


def stable(data):
    return sha256(dumps(data).encode()).hexdigest()


def numeric(value):
    return float(value) if value is not None and isfinite(value) else None


def summary(values):
    values = [value for value in values if value is not None]
    n = len(values)
    return {"n": n, "mean": numeric(np.mean(values)) if n else None,
            "sd": numeric(np.std(values, ddof=1)) if n > 1 else None,
            "minimum": min(values) if n else None, "maximum": max(values) if n else None,
            "median": numeric(np.median(values)) if n else None,
            "q1": numeric(np.quantile(values, 0.25)) if n else None,
            "q3": numeric(np.quantile(values, 0.75)) if n else None}


def paired(rows, medium, alpha):
    included = [row for row in rows if row["eligibility"][medium]]
    excluded = [{"stall": row["stall"], "reason": row["exclusion"][medium]} for row in rows if not row["eligibility"][medium]]
    am = np.array([row["AM"][medium]["log"] for row in included])
    pm = np.array([row["PM"][medium]["log"] for row in included])
    difference = np.round(pm - am, 12)
    n = len(included)
    assumption = {"shapiro_w": None, "shapiro_p": None, "ties": 0, "zeros": 0, "qq": [], "outliers": []}
    result = {"n": n, "df": n - 1 if n > 1 else None, "excluded": excluded,
              "mean_difference": numeric(np.mean(difference)) if n else None, "t": None, "p": None,
              "ci_low": None, "ci_high": None, "d_z": None, "wilcoxon": None, "wilcoxon_p": None,
              "am": summary(am), "pm": summary(pm), "difference": difference.tolist(), "assumptions": assumption}
    if n == 0:
        return result
    nonzero = difference[difference != 0]
    assumption["zeros"] = n - len(nonzero)
    assumption["ties"] = len(nonzero) - len(np.unique(np.abs(nonzero)))
    if n > 1 and np.ptp(difference) > 0:
        test = stats.ttest_rel(np.round(difference, 12), np.zeros(n))
        ci = test.confidence_interval(confidence_level=1 - alpha)
        result.update({"t": numeric(test.statistic), "p": numeric(test.pvalue),
                       "ci_low": numeric(ci.low), "ci_high": numeric(ci.high),
                       "d_z": numeric(np.mean(difference) / np.std(difference, ddof=1))})
        expected, observed = stats.probplot(difference, fit=False)
        assumption["qq"] = [[float(x), float(y)] for x, y in zip(expected, observed, strict=True)]
        if n >= 3:
            shapiro = stats.shapiro(difference)
            assumption["shapiro_w"], assumption["shapiro_p"] = numeric(shapiro.statistic), numeric(shapiro.pvalue)
            first, third = np.quantile(difference, [0.25, 0.75])
            distance = 1.5 * (third - first)
            assumption["outliers"] = [row["stall"] for row, value in zip(included, difference, strict=True)
                                      if value < first - distance or value > third + distance]
    if n > 1 and len(nonzero):
        method = stats.PermutationMethod(n_resamples=np.inf if n <= 12 else 9999, rng=np.random.default_rng(4501))
        test = stats.wilcoxon(difference, zero_method="wilcox", alternative="two-sided", method=method)
        result["wilcoxon"], result["wilcoxon_p"] = numeric(test.statistic), numeric(test.pvalue)
    return result


def spearman(rows, medium):
    selected = [row for row in rows if row["eligibility"][medium] and row["sanitary"] is not None]
    x = np.array([row["sanitary"] for row in selected], dtype=float)
    y = np.array([(row["AM"][medium]["log"] + row["PM"][medium]["log"]) / 2 for row in selected])
    n = len(selected)
    points = [{"stall": row["stall"], "score": int(a), "load": float(b)} for row, a, b in zip(selected, x, y, strict=True)]
    result = {"n": n, "rho": None, "p": None, "mode": "Unavailable", "points": points,
              "excluded_stalls": [row["stall"] for row in rows if row not in selected]}
    if n < 3 or np.ptp(x) == 0 or np.ptp(y) == 0:
        return result
    xr, yr = stats.rankdata(x), stats.rankdata(y)
    xr, yr = xr - xr.mean(), yr - yr.mean()
    weight = np.linalg.norm(xr) * np.linalg.norm(yr)
    observed = float(xr @ yr / weight)
    exact = n <= 8
    if exact:
        samples = yr[np.array(list(permutations(range(n))), dtype=int)]
    else:
        rng = np.random.default_rng(4501)
        samples = np.array([rng.permutation(yr) for _ in range(9999)])
    extreme = int(np.count_nonzero(np.abs(samples @ xr / weight) + 1e-12 >= abs(observed)))
    result.update({"rho": observed, "p": (extreme + (not exact)) / (len(samples) + (not exact)),
                   "mode": "Exact stall-label permutation" if exact else "9,999 seeded permutations"})
    return result


def datasets(scope, field, lab):
    cfu = {(row["sample"], row["medium"]): row for row in lab["results"]}
    sensory = {row["sample"]: row for row in field["sensory"]}
    environmental = defaultdict(dict)
    sanitary = defaultdict(list)
    for row in field["environment"]:
        if row["period"]:
            environmental[sample_key(row["stall"], row["period"])][row["parameter"]] = row["value"]
    for row in field["sanitary"]:
        sanitary[row["stall"]].append(row["score"])
    samples = []
    by_stall = defaultdict(dict)
    for row in scope["samples"]:
        sample = row | {medium: cfu.get((row["id"], medium), {"status": "Missing", "value": None, "log": None})
                        for medium in ("PCA", "MCA")}
        sample.update({"sensory": sensory.get(row["id"]), "environment": environmental[row["id"]]})
        samples.append(sample)
        by_stall[row["stall"]][row["period"]] = sample
    pairs = []
    for stall, periods in sorted(by_stall.items()):
        scores = sanitary[stall]
        row = {"stall": stall, "AM": periods.get("AM"), "PM": periods.get("PM"), "eligibility": {}, "exclusion": {},
               "differences": {}, "sanitary": sum(scores) if len(scores) == 8 and all(score in {0, 1} for score in scores) else None}
        for medium in ("PCA", "MCA"):
            missing = [f"{period}: {sample[medium]['status']}" if sample else f"{period}: Missing sample"
                       for period in ("AM", "PM") if not (sample := row[period]) or sample[medium]["log"] is None]
            row["eligibility"][medium] = not missing
            row["exclusion"][medium] = "; ".join(missing) if missing else None
            row["differences"][medium] = row["PM"][medium]["log"] - row["AM"][medium]["log"] if not missing else None
        pairs.append(row)
    return samples, pairs


def table(number, title, columns, rows):
    return {"number": number, "title": title, "columns": columns, "rows": rows}


def analysis(scope, field, lab, issues, approved, workbook_files):
    samples, pairs = datasets(scope, field, lab)
    signatures = [(entry["file"], entry["sheet"], entry["cells"]) for entry in workbook_files]
    scientific = [entry["id"] for (kind, _), entry in approved.items() if kind in {"scientific", "control", "plate_correction"}]
    fingerprint = stable([samples, signatures, scientific])
    dataset_approval = approved.get(("dataset", "analysis"))
    analysis_plan = approved.get(("analysis_plan", "paired"))
    data_ready = bool(dataset_approval and dataset_approval["basis"] == fingerprint)
    method_ready = lab["criteria_status"] == "Approved"
    blockers = [item["id"] for item in issues if item["severity"] == "critical" and item["status"] != "resolved"
                and item["id"].startswith(("DATA-", "LAB-", "CFU-", "SRC-002"))]
    lab_review = approved.get(("scientific", "laboratory-validation"))
    laboratory_decisions = [entry["id"] for (kind, target), entry in approved.items() if kind in {"control", "plate_correction"}
                            or kind == "scientific" and target in {"lab-policy", "plate-inventory", "controls",
                                                                  "above-range-mca", "dilution-review", "method-description"}]
    lab_basis = stable([signatures, laboratory_decisions, [row["value"] for row in lab["results"]]])
    lab_ready = bool(lab_review and lab_review["basis"] == lab_basis and method_ready and not blockers)
    plan = PROVISIONAL_PLAN | (analysis_plan["value"] if analysis_plan else {})
    final = bool(samples and data_ready and lab_ready and analysis_plan)
    rows_by = defaultdict(list)
    for item in field["sanitary"]:
        rows_by[item["item"]].append(item["score"])
    field_rows = []
    for name, values in rows_by.items():
        valid = [value for value in values if value is not None]
        field_rows.append([name, "Stall", len(valid), sum(valid) if valid else None, 100 * sum(valid) / len(valid) if valid else None, None, None])
    environmental = defaultdict(list)
    for row in field["environment"]:
        environmental[(row["parameter"], row["period"])].append(row["value"])
    for (parameter, period), values in sorted(environmental.items(), key=lambda value: str(value[0])):
        distribution = summary(values)
        continuous = "Temperature" in parameter or "Humidity" in parameter
        field_rows.append([parameter, period, distribution["n"],
                           distribution["mean"] if continuous else sum(value for value in values if value is not None) if distribution["n"] else None,
                           None if continuous else 100 * distribution["mean"] if distribution["n"] else None,
                           distribution["sd"] if continuous else None,
                           [distribution["minimum"], distribution["maximum"]] if continuous and distribution["n"] else None])
    sensory_rows = []
    for period in ("AM", "PM"):
        rows = [entry for entry in field["sensory"] if entry["period"] == period]
        distribution = summary([entry["total"] for entry in rows])
        category = Counter(entry["category"] for entry in rows if entry["category"])
        sensory_rows.append([period, distribution["n"], distribution["median"], distribution["q1"], distribution["q3"],
                             category.get("Fresh", 0), category.get("Borderline", 0), category.get("Spoiled or unacceptable", 0),
                             category.get("Undefined", 0)])
    tables = [
        table(1, "Sanitary practices and environmental conditions",
              ["Instrument", "Level / period", "n", "Count / mean", "Percent yes", "SD", "Range"], field_rows),
        table(2, "Organoleptic quality", ["Period", "n", "Median", "Q1", "Q3", "Fresh", "Borderline", "Spoiled", "Undefined"], sensory_rows),
    ]
    comparison, correlation = {}, {}
    for index, (medium, title) in enumerate((("PCA", "Total Plate Count"), ("MCA", "Presumptive coliform count")), 3):
        counts = []
        for period in ("AM", "PM"):
            period_samples = [row for row in samples if row["period"] == period]
            distribution = summary([row[medium]["log"] for row in period_samples])
            counts.append([period, distribution["n"], distribution["mean"], distribution["sd"],
                           distribution["minimum"], distribution["maximum"], len(period_samples) - distribution["n"]])
        tables.append(table(index, title, ["Period", "Available n", "Mean log₁₀ CFU/g", "SD", "Minimum", "Maximum", "Unquantified"], counts))
        comparison[medium] = paired(pairs, medium, plan["alpha"])
        correlation[medium] = spearman(pairs, medium)
    p_values = sorted((row["p"], medium) for medium, row in comparison.items() if row["p"] is not None and medium in plan["endpoints"])
    adjusted = None
    if plan["multiplicity"] == "holm":
        adjusted = {}
        previous = 0.0
        for index, (p, medium) in enumerate(p_values):
            previous = max(previous, min(1.0, p * (len(p_values) - index)))
            adjusted[medium] = previous
    for medium, row in comparison.items():
        row["holm_p"] = adjusted.get(medium) if adjusted else None
    tables.extend([
        table(5, "Matched morning–afternoon comparison (PM minus AM)", ["Medium", "Pairs", "Mean log difference", "CI lower",
              "CI upper", "t", "df", "p", "Holm p", "Paired d_z", "Wilcoxon p"],
              [[medium, row["n"], row["mean_difference"], row["ci_low"], row["ci_high"], row["t"], row["df"],
                row["p"], row["holm_p"], row["d_z"], row["wilcoxon_p"]] for medium, row in comparison.items()]),
        table(6, "Exploratory stall-level Spearman correlation", ["Medium", "Stalls", "ρ", "Permutation p", "Method"],
              [[medium, row["n"], row["rho"], row["p"], row["mode"]] for medium, row in correlation.items()]),
    ])
    shared = Counter()
    for row in pairs:
        dates = {date for period in ("AM", "PM") if row[period] for date in row[period]["dates"]}
        shared.update(dates)
    return {"status": "Approved" if final else "Provisional", "samples": samples, "pairs": pairs, "tables": tables,
            "paired": comparison, "spearman": correlation, "plan": plan, "plan_approved": bool(analysis_plan), "data_approved": data_ready,
            "lab_approved": lab_ready, "blockers": blockers, "dataset_hash": fingerprint,
            "lab_basis": lab_basis,
            "shared_dates": [key for key, count in sorted(shared.items()) if count > 1],
            "software": {"scipy": scipy.__version__, "numpy": np.__version__}}
