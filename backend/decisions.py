from datetime import date

from pydantic import BaseModel, Field

from .dataset import count_value
from .store import dumps, now, uid


SCIENTIFIC = {"study-scope", "sampling-dates", "controls", "plate-inventory", "lab-policy", "above-range-mca", "dilution-review",
              "method-description", "sensory-seven", "sanitary-thresholds", "objective-two", "laboratory-validation"}
KINDS = {"scientific", "plate_correction", "control", "dataset", "analysis_plan", "adviser", "revision", "task", "citation"}


class SourceLink(BaseModel):
    file: str = Field(min_length=1, max_length=64)
    locator: str = Field(default="", max_length=240)


class DecisionRequest(BaseModel):
    kind: str
    target: str = Field(min_length=1, max_length=180)
    note: str = Field(min_length=3, max_length=12000)
    value: dict = Field(default_factory=dict)
    evidence: list[SourceLink] = Field(default_factory=list, max_length=16)
    state: str = "approved"
    audit: str | None = None


def validated(store, connection, request, current, current_basis):
    kind, target, value = request.kind, request.target, request.value.copy()
    state = request.state
    if kind not in KINDS or state not in {"proposed", "approved", "rejected", "revoked", "awaiting_evidence", "resumed"} or len(request.note.strip()) < 3:
        raise ValueError("Supply a valid decision kind, status, and rationale.")
    refs = []
    for ref in request.evidence:
        row = connection.execute("SELECT * FROM files WHERE id=? AND extraction IS NOT NULL", (ref.file,)).fetchone()
        if not row:
            raise ValueError("One of the evidence records could not be opened.")
        locator = ref.locator
        if locator:
            from .store import unpack
            extraction = unpack(row["extraction"])
            available = {item["id"] for item in extraction["passages"]}
            if locator not in available:
                if not locator.startswith("sheet:") or "!" not in locator:
                    raise ValueError("An evidence locator could not be verified.")
                name, address = locator[6:].rsplit("!", 1)
                if not any(sheet["name"] == name and any(cell["address"] == address for cell in sheet["cells"])
                           for sheet in extraction["sheets"]):
                    raise ValueError("An evidence cell could not be verified.")
        refs.append({"file": ref.file, "locator": locator, "label": row["name"] + (f" · {locator}" if locator else ""),
                     "role": row["role"], "sha": row["sha"]})
    if state in {"approved", "revoked"} and kind not in {"adviser", "task"} and not refs:
        raise ValueError("Attach supporting evidence before recording this decision.")
    if state == "approved" and kind in {"scientific", "plate_correction", "dataset", "analysis_plan", "control", "revision", "citation", "task"}:
        if not current or request.audit != current["id"] or current["input_hash"] != current_basis:
            raise ValueError("The audit inputs changed. Open the current audit before approving.")
    snapshot = current["snapshot"] if current else {}
    basis = current["input_hash"] if current else None
    if state in {"awaiting_evidence", "resumed"} and (
        kind != "task" or not current or request.audit != current["id"] or current_basis != basis or
        not any(row["id"] == target and row["status"] in {"Actionable", "Awaiting evidence"}
                for row in snapshot.get("roadmap", {}).get("tasks", []))
    ):
        raise ValueError("Open an available task from the current roadmap.")
    if state == "approved":
        if kind == "plate_correction":
            if not any(item["id"] == target for item in snapshot.get("plates", [])):
                raise ValueError("Choose an existing plate record.")
            if not any(ref["role"] in {"laboratory evidence", "plate photograph"} for ref in refs):
                raise ValueError("Attach a laboratory record or plate photograph supporting the correction.")
            observed = count_value(value.get("count"))
            if observed is None:
                raise ValueError("Use a nonnegative whole count, TNTC, or TFTC.")
            value = {"count": observed}
        elif kind == "control":
            if not any(ref["role"] == "laboratory evidence" for ref in refs):
                raise ValueError("A control record requires primary laboratory evidence.")
            if value.get("medium") not in {"PCA", "MCA"} or not value.get("allocation") or not value.get("type"):
                raise ValueError("Enter the medium, control type, and sample, stall, or batch allocation.")
            date.fromisoformat(str(value.get("date")))
            observed = count_value(value.get("result"))
            if observed is None:
                raise ValueError("Enter the documented control count or recorded qualitative status.")
            value["result"] = observed
        elif kind == "scientific":
            if target not in SCIENTIFIC:
                raise ValueError("Choose a supported research decision.")
            if target in {"plate-inventory", "controls", "lab-policy", "laboratory-validation", "above-range-mca", "dilution-review"}:
                if not any(ref["role"] in {"laboratory evidence", "plate photograph"} for ref in refs):
                    raise ValueError("Attach primary laboratory evidence for this decision.")
            if target == "lab-policy":
                for medium in ("PCA", "MCA"):
                    limits = value.get(medium)
                    if not isinstance(limits, list) or len(limits) != 2 or any(type(item) is not int for item in limits) or not (0 <= limits[0] < limits[1]):
                        raise ValueError("Enter two ordered whole-number limits for each medium.")
                if type(value.get("volume_ml")) not in {int, float} or not 0 < value["volume_ml"] <= 100:
                    raise ValueError("Enter the verified calculation volume in mL.")
                if not value.get("dilution_basis"):
                    raise ValueError("Describe the verified dilution basis.")
            if target == "plate-inventory" and (value.get("includes_controls") not in {"yes", "no"} or not value.get("allocation")):
                raise ValueError("Document whether medium totals include controls and how the controls were allocated.")
            if target == "sensory-seven" and value.get("category") not in {"Fresh", "Borderline", "Spoiled or unacceptable"}:
                raise ValueError("Record the approved category for score 7.")
            if target == "laboratory-validation":
                statistics = snapshot.get("statistics", {})
                if statistics.get("blockers") or snapshot["laboratory"]["criteria_status"] != "Approved":
                    raise ValueError("Resolve critical laboratory and dataset findings and approve the method first.")
                basis = statistics["lab_basis"]
        elif kind == "dataset":
            stats = snapshot.get("statistics", {})
            if target != "analysis" or not stats.get("samples") or stats["blockers"] or not stats["lab_approved"]:
                raise ValueError("Complete laboratory review and resolve blocking findings before approving this dataset.")
            basis = stats["dataset_hash"]
        elif kind == "analysis_plan":
            if (target != "paired" or type(value.get("alpha")) not in {int, float}
                    or not 0.01 <= value["alpha"] <= 0.10
                    or value.get("multiplicity") not in {"holm", "none"}
                    or not isinstance(value.get("endpoints"), list) or not value["endpoints"]
                    or any(item not in {"PCA", "MCA"} for item in value["endpoints"])
                    or value.get("unquantified") != "complete pairs with separate disclosure"
                    or value.get("correlation_aggregation") != "matched log mean"):
                raise ValueError("Confirm endpoints, alpha, multiplicity, matched log mean, and the supported complete-pair policy.")
        elif kind == "revision":
            finding = next((item for item in snapshot.get("issues", []) if item["id"] == target), None)
            if not value.get("text") or not finding:
                raise ValueError("Choose a current finding and provide revision wording.")
            allowed = {link["locator"] for link in finding["evidence"] if link["file"] == snapshot.get("manuscript")
                       and link["locator"].startswith("p:")}
            if value.get("locator") not in allowed:
                raise ValueError("Choose the exact DOCX paragraph to replace from the finding's source evidence.")
            value["manuscript"] = snapshot.get("manuscript")
        elif kind == "citation":
            if (not any(row["id"] == target for row in snapshot.get("literature", {}).get("citations", []))
                    or value.get("support") not in {"supports", "partial", "unsupported"}
                    or not any(ref["role"] == "literature" for ref in refs)):
                raise ValueError("Choose a current citation and attach the literature you reviewed.")
        elif kind == "task":
            task = next((item for item in snapshot.get("roadmap", {}).get("tasks", []) if item["id"] == target), None)
            if not task or not task["manual"] or task["status"] == "Blocked":
                raise ValueError("This research task cannot be signed off yet.")
            if not refs:
                raise ValueError("Attach the evidence reviewed for this task.")
            value["manuscript"] = snapshot.get("manuscript")
            if task["phase"] >= 6:
                value["dataset"] = snapshot["statistics"]["dataset_hash"]
    return value, refs, basis


def record(store, connection, request, current, current_basis):
    value, refs, basis = validated(store, connection, request, current, current_basis)
    decision_id = uid()
    connection.execute(
        "INSERT INTO decisions(id,kind,target,state,note,value,evidence,basis,created) VALUES(?,?,?,?,?,?,?,?,?)",
        (decision_id, request.kind, request.target, request.state, request.note.strip(),
         dumps(value), dumps(refs), basis, now()),
    )
    store.event(connection, f"Recorded {request.state} {request.kind.replace('_', ' ')}", request.target)
    return decision_id
