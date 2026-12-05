from collections import Counter, defaultdict
from datetime import date, datetime
from itertools import product
from math import isclose
import re

from .sources import clean


def evidence(file, locator, label=None):
    return {"file": file["id"], "locator": locator, "label": label or f"{file['name']} · {locator}"}


def issue(code, title, severity, objective, actual, action, sources=(), *, decision=None, expected=None):
    return {"id": code, "rule": code.split(":")[0], "version": 1, "title": title, "severity": severity,
            "objectives": objective, "actual": actual, "action": action, "expected": expected or action,
            "evidence": list(sources), "decision": decision, "status": "open"}


def stall_number(value):
    match = re.fullmatch(r"(?:stall\s*|#\s*)?(\d+)", clean(value), re.I)
    return int(match[1]) if match else None


def period_label(value):
    return {"morning": "AM", "am": "AM", "a.m.": "AM", "afternoon": "PM", "pm": "PM", "p.m.": "PM"}.get(
        clean(value).casefold()
    )


def barangay_label(value):
    name = clean(value).upper()
    return {"SAN NICOLAS 2": "SAN NICOLAS II", "SAN NICOLAS 1": "SAN NICOLAS I",
            "SANTA CRUZ": "STA. CRUZ"}.get(name, name)


def integer(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, str) and re.fullmatch(r"\d+", value.strip()):
        return int(value.strip())
    if isinstance(value, (int, float)) and value >= 0 and value == int(value):
        return int(value)
    return None


def count_value(value):
    text = clean(value).upper()
    return integer(value) if integer(value) is not None else text if text in {"TNTC", "TFTC"} else None


def rows(sheet):
    table = defaultdict(dict)
    for cell in sheet["cells"]:
        table[cell["row"]][cell["column"]] = cell
    return table


def pick(row, *columns):
    return [row.get(column, {}).get("value") for column in columns]


def sheet_ref(file, sheet, row, column, label=None):
    address = row.get(column, {}).get("address")
    return evidence(file, f"sheet:{sheet}!{address}", label) if address else None


def plate_key(stall, period, medium, replicate, dilution):
    return f"S{stall}/{period}/{medium}/D{dilution}/R{replicate}"


def sample_key(stall, period):
    return f"S{stall}-{'MOR' if period == 'AM' else 'AFT'}"


def put_plate(file, sheet, row, column, values, views, findings):
    stall, barangay, period, medium, replicate, dilution, observed = values
    stall, period, replicate, dilution = stall_number(stall), period_label(period), integer(replicate), integer(dilution)
    medium = clean(medium).upper()
    ref = sheet_ref(file, sheet, row, column) or sheet_ref(file, sheet, row, 1)
    if not all((stall, period, replicate, dilution)) or medium not in {"PCA", "MCA"}:
        findings.append(issue(f"DATA-KEY:{file['id']}:{ref['locator'] if ref else len(findings)}",
                              "Unrecognized plate identifiers", "critical", [2, 3, 4], str(values[:6]),
                              "Confirm stall, period, medium, replicate, and dilution from the record.", [ref] if ref else []))
        return
    key = plate_key(stall, period, medium, replicate, dilution)
    views[key].append({"source": ref, "sheet": sheet, "original": observed, "count": count_value(observed),
                       "stall": stall, "sample": sample_key(stall, period), "period": period, "medium": medium,
                       "replicate": replicate, "dilution": dilution, "barangay": barangay_label(barangay)})


def plate_views(file, sheet, table, views, findings):
    if sheet in {"Raw Counts", "Bacterial Raw Long"}:
        for index, row in table.items():
            if index == 1 or not row.get(1):
                continue
            layout = (1, 2, 3, 4, 5, 6, 8) if sheet == "Raw Counts" else (1, 2, 3, 5, 4, 6, 8)
            put_plate(file, sheet, row, 8, pick(row, *layout), views, findings)
        return
    stall = barangay = replicate = None
    for _, row in sorted(table.items()):
        first, second = pick(row, 1, 2)
        if isinstance(first, str) and first.strip().upper().startswith("STALL "):
            stall = first
        if isinstance(second, str) and second.upper().startswith("DUPLICATE "):
            replicate = second.split()[-1]
            if first:
                barangay = first
        if not isinstance(second, str) or not second.startswith("Dilution"):
            continue
        for period, medium, column in (("AM", "PCA", 2), ("AM", "MCA", 4), ("PM", "PCA", 6), ("PM", "MCA", 8)):
            label, observed = pick(row, column, column + 1)
            dilution = clean(label).rsplit(" ", 1)[-1]
            put_plate(file, sheet, row, column + 1, (stall, barangay, period, medium, replicate, dilution, observed),
                      views, findings)


def normalized_date(value):
    try:
        value = clean(value)
        return (datetime.strptime(value, "%m/%d/%y").date() if "/" in value and len(value.rsplit("/", 1)[-1]) == 2
                else datetime.strptime(value, "%m/%d/%Y").date() if "/" in value
                else date.fromisoformat(value[:10])).isoformat()
    except (ValueError, TypeError):
        return None


def normalize_field(parameter, cell):
    raw = cell.get("value")
    text = clean(raw)
    if "Temperature" in parameter:
        match = re.fullmatch(r"([+-]?\d+(?:\.\d+)?)\s*(?:°?\s*C)?", text, re.I)
        return float(match[1]) if match and -20 <= float(match[1]) <= 65 else None
    if "Humidity" in parameter:
        match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(%)?", text)
        if not match:
            return None
        value = float(match[1])
        if not match[2] and value < 1 and ("%" in cell.get("format", "") or isinstance(raw, (int, float))):
            value *= 100
        if not match[2] and value == 1 and "%" not in cell.get("format", ""):
            return None
        return value if value <= 100 else None
    return {"0": 0, "1": 1, "yes": 1, "no": 0}.get(text.casefold())


def field_views(file, sheet, table, fields, findings):
    for index, row in table.items():
        if index == 1 or not row.get(1):
            continue
        stall = stall_number(pick(row, 1)[0])
        if not stall:
            continue
        if sheet == "Organoleptic Clean":
            _, _, identifier, label, *scores = pick(row, *range(1, 10))
            period = period_label(label)
            if not period:
                continue
            key = sample_key(stall, period)
            values = [integer(value) for value in scores]
            refs = [sheet_ref(file, sheet, row, column) for column in range(5, 10) if column in row]
            fields["sensory"][key].append({"sample": key, "stall": stall, "period": period, "scores": values,
                                          "identifier": identifier, "evidence": refs})
        elif sheet == "Checklist Clean":
            _, _, on, item, value, note = pick(row, *range(1, 7))
            fields["sanitary"][(stall, clean(item).casefold())].append({
                "stall": stall, "item": clean(item), "date": normalized_date(on), "score": integer(value),
                "note": note, "evidence": [ref for column in (4, 5) if (ref := sheet_ref(file, sheet, row, column))],
            })
        else:
            _, _, on, time, parameter, original = pick(row, *range(1, 7))
            parameter = clean(parameter)
            # The normalized sheet carries nominal period markers. Exact times require original field evidence.
            period = ("AM" if time in {0.25, "06:00:00"} else "PM" if time in {0.5, "12:00:00"} else
                      period_label(time))
            key = (stall, period, parameter)
            fields["environment"][key].append({
                "stall": stall, "period": period, "date": normalized_date(on), "recorded_time": time,
                "exact_time": None, "parameter": parameter, "original": original,
                "value": normalize_field(parameter, row.get(6, {})),
                "evidence": [ref for column in (3, 4, 6) if (ref := sheet_ref(file, sheet, row, column))],
            })


def collect(files, approved):
    views = defaultdict(list)
    fields = {name: defaultdict(list) for name in ("sensory", "sanitary", "environment")}
    cfu_views = defaultdict(list)
    findings = []
    inventory = []
    for file in files:
        if file["role"] != "dataset":
            continue
        recognized = 0
        for worksheet in file["extraction"]["sheets"]:
            sheet = worksheet["name"]
            alias = sheet.strip()
            table = rows(worksheet)
            errors = [item for item in worksheet["cells"] if "e" in (item["type"], item["cached_type"])]
            inventory.append({"file": file["id"], "name": file["name"], "sheet": sheet, "rows": worksheet["rows"],
                              "cells": len(worksheet["cells"]), "formulas": sum(bool(item["formula"]) for item in worksheet["cells"]),
                              "errors": len(errors)})
            if errors:
                findings.append(issue(f"DATA-CACHE:{file['id']}:{sheet}", "Workbook formula errors", "warning", [2, 3, 4],
                                      f"{len(errors)} cached Excel errors in {sheet}.",
                                      "Review the workbook formula or use an independently recalculated result.",
                                      [evidence(file, f"sheet:{sheet}!{item['address']}") for item in errors[:4]]))
            if alias in {"Raw Counts", "Bacterial Raw Long", "bacterial load (2)"}:
                recognized += 1
                plate_views(file, sheet, table, views, findings)
            elif alias in {"Organoleptic Clean", "Checklist Clean", "Environment Clean"}:
                recognized += 1
                field_views(file, sheet, table, fields, findings)
            elif alias == "CFU Results":
                for index, row in table.items():
                    stall, _, label, medium, low, high, first, second = pick(row, *range(1, 9))
                    period, stall = period_label(label), stall_number(stall)
                    if index == 1 or not stall or not period or medium not in {"PCA", "MCA"}:
                        continue
                    cached, logarithm = pick(row, 13, 14)
                    cfu_views[(stall, period, medium)].append({
                        "selection": [integer(first), integer(second)], "limits": [integer(low), integer(high)],
                        "cached": cached, "log": logarithm,
                        "evidence": [ref for column in (7, 8, 13, 14, 15) if (ref := sheet_ref(file, sheet, row, column))],
                    })
        if not recognized:
            findings.append(issue(f"DATA-SCHEMA:{file['id']}", "Workbook mapping needs review", "critical", [1, 2, 3, 4],
                                  "No KIESIS observation sheet was found.",
                                  "Use a recognized sheet layout or archive this workbook as supporting evidence.",
                                  [evidence(file, "", file["name"])]))
    plates = []
    for key, candidates in sorted(views.items()):
        candidates.sort(key=lambda row: {"Raw Counts": 0, "Bacterial Raw Long": 1}.get(row["sheet"], 2))
        unique_sources = {(row["source"]["file"], row["sheet"]) for row in candidates if row["source"]}
        counts = {row["count"] for row in candidates}
        places = {row["barangay"] for row in candidates if row["barangay"]}
        conflict = len(counts) > 1 or len(places) > 1 or len(unique_sources) != len(candidates)
        trusted = approved.get(("plate_correction", key))
        refs = [row["source"] for row in candidates if row["source"]]
        selected = trusted["value"]["count"] if trusted else next(iter(counts)) if not conflict else None
        first = candidates[0]
        plate = {k: first[k] for k in ("stall", "sample", "period", "medium", "replicate", "dilution")}
        plate.update({"id": key, "barangay": next(iter(places)) if len(places) == 1 else None, "count": selected,
                      "state": "Corrected" if trusted else "Conflict" if conflict else "Missing" if selected is None else "Recorded",
                      "observations": candidates, "evidence": refs, "correction": trusted["id"] if trusted else None})
        plates.append(plate)
        if selected is None:
            findings.append(issue("DATA-PLATE:" + key, "Conflicting or unavailable raw plate count", "critical", [2, 3, 4],
                                  f"{key} has {len(candidates)} source observations and no agreed count.",
                                  "Compare original readings and record an evidence-backed correction.", refs))
    joined = {}
    for name, values in fields.items():
        joined[name] = []
        for key, candidates in sorted(values.items(), key=lambda row: str(row[0])):
            first = candidates[0]
            compare = {"sensory": ("scores", "identifier"), "sanitary": ("score", "date"),
                       "environment": ("value", "date", "period")}[name]
            conflict = any(any(row[column] != first[column] for column in compare) for row in candidates[1:])
            refs = [ref for row in candidates for ref in row["evidence"]]
            item = first | {"evidence": refs, "status": "conflict" if conflict else "recorded"}
            if name == "sensory":
                scores = item["scores"]
                total = sum(scores) if not conflict and all(value in {1, 2, 3} for value in scores) else None
                signed = approved.get(("scientific", "sensory-seven"))
                item.update({"total": total, "category": (
                    "Fresh" if total and total >= 12 else "Borderline" if total and total >= 8 else
                    signed["value"]["category"] if total == 7 and signed else "Undefined" if total == 7 else
                    "Spoiled or unacceptable" if total else None
                )})
            elif name == "sanitary":
                item["score"] = item["score"] if not conflict and item["score"] in {0, 1} else None
            else:
                if conflict:
                    item["value"] = None
            if conflict or item.get({"sensory": "total", "sanitary": "score", "environment": "value"}[name]) is None:
                findings.append(issue(f"DATA-FIELD:{name}:{key}", "Field value needs verification", "warning", [1, 2, 4],
                                      f"{name.title()} observation {key} has a conflict, missing value, or invalid format.",
                                      "Compare the source field observations and record a revised workbook.", refs[:5]))
            joined[name].append(item)
    return plates, joined, cfu_views, inventory, findings


def sample_inventory(plates, fields):
    samples = {}
    for plate in plates:
        sample = samples.setdefault(plate["sample"], {"id": plate["sample"], "stall": plate["stall"],
                                    "period": plate["period"], "barangay": plate["barangay"],
                                    "dates": [], "evidence": plate["evidence"][:2]})
        if sample["barangay"] != plate["barangay"]:
            sample["barangay"] = None
    for item in fields["environment"]:
        key = sample_key(item["stall"], item["period"]) if item["period"] else None
        if key in samples and item["date"] and item["date"] not in samples[key]["dates"]:
            samples[key]["dates"].append(item["date"])
    pairs = defaultdict(set)
    places = {}
    for row in samples.values():
        pairs[row["stall"]].add(row["period"])
        places.setdefault(row["stall"], row["barangay"])
    missing = [
        plate_key(row["stall"], row["period"], medium, rep, dilution)
        for row in samples.values() for medium, rep, dilution in product(("PCA", "MCA"), (1, 2), (1, 2, 3, 4))
    ]
    keys = {plate["id"] for plate in plates}
    return {
        "samples": list(samples.values()), "stalls": len(pairs),
        "pairs": sum(periods == {"AM", "PM"} for periods in pairs.values()),
        "barangays": dict(Counter(name for name in places.values() if name)), "plates": dict(Counter(p["medium"] for p in plates)),
        "missing_plates": [key for key in missing if key not in keys],
        "dates": sorted({on for row in samples.values() for on in row["dates"]}),
    }


def check_consolidated_values(files, results):
    recalculated = {(row["stall"], row["period"], row["medium"]): row for row in results}
    findings = []
    for file in files:
        master = next((sheet for sheet in file["extraction"]["sheets"] if sheet["name"].strip() == "Consolidated Master"), None)
        if not master:
            continue
        mismatches, missing, refs = 0, 0, []
        for index, row in rows(master).items():
            stall, period = pick(row, 1, 4)
            if index == 1 or not (stall := stall_number(stall)) or not (period := period_label(period)):
                continue
            for medium, cfu, logarithm in (("PCA", 14, 15), ("MCA", 16, 17)):
                expected = recalculated.get((stall, period, medium))
                if not expected or expected["value"] is None:
                    continue
                actual, log = pick(row, cfu, logarithm)
                if actual is None and log is None:
                    missing += 1
                    ref = sheet_ref(file, master["name"], row, 18) or sheet_ref(file, master["name"], row, 1)
                elif not (isinstance(actual, (int, float)) and isinstance(log, (int, float))
                          and isclose(expected["value"], actual, rel_tol=1e-8, abs_tol=1e-7)
                          and isclose(expected["log"], log, rel_tol=1e-8, abs_tol=1e-7)):
                    mismatches += 1
                    ref = sheet_ref(file, master["name"], row, cfu) or sheet_ref(file, master["name"], row, 1)
                else:
                    continue
                if ref:
                    refs.append(ref)
        if missing or mismatches:
            findings.append(issue("DATA-MASTER:" + file["id"], "Consolidated master values need review", "warning", [2, 3, 4],
                                  f"{file['name']} has {missing} empty and {mismatches} discordant CFU/log result pairs.",
                                  "Review the derived sheet and use the independently computed dataset for analysis.",
                                  refs[:8]))
    return findings
