from test_foundation import client, wait
from backend.sources import PRIMARY_DATASET


def test_real_kiesis_audit(tmp_path):
    with client(tmp_path) as api:
        api.get("/")
        job = api.post("/api/files/seed").json()["job"]
        result = wait(api, job)
        assert result["status"] == "complete", result
        snapshot = api.get("/api/state").json()["snapshot"]
        assert {row["name"] for row in snapshot["sheets"]} == {PRIMARY_DATASET}
        assert len(snapshot["scope"]["samples"]) == 16
        assert snapshot["scope"]["pairs"] == 8
        assert snapshot["scope"]["stalls"] == 8
        assert snapshot["scope"]["plates"] == {"PCA": 128, "MCA": 128}
        assert len(snapshot["field"]["sanitary"]) == 64
        assert len(snapshot["field"]["environment"]) == 96
        assert len(snapshot["field"]["sensory"]) == 16
        lab = snapshot["laboratory"]
        assert len(lab["dilution_checks"]) == 26
        assert sum(item["flag"] for item in lab["dilution_checks"]) == 22
        assert lab["scenarios"]["Workbook criteria"]["Countable"] == 144
        assert lab["scenarios"]["Manuscript criteria"]["Countable"] == 180
        result = next(item for item in lab["results"] if item["id"] == "S4/PM/MCA")
        assert result["status"] == "Above range"
        assert result["value"] is None
        assert snapshot["historical"]["report_count"] == 1
        codes = {item["id"] for item in snapshot["issues"]}
        assert {"MAN-001", "MAN-002", "MAN-003", "MAN-005", "MAN-006", "LAB-001"} <= codes
        issue = next(item for item in snapshot["issues"] if item["id"] == "CFU-002:S4/PM/MCA")
        for ref in issue["evidence"]:
            source = api.get("/api/files/" + ref["file"]).json()
            sheet, cell = ref["locator"][6:].rsplit("!", 1)
            actual = next(item for item in source["extraction"]["sheets"] if item["name"] == sheet)
            assert any(item["address"] == cell for item in actual["cells"])


def test_selecting_a_workbook_replaces_the_analysis_source(tmp_path):
    from io import BytesIO
    from openpyxl import Workbook

    with client(tmp_path) as api:
        api.get("/")
        seed = api.post("/api/files/seed").json()
        assert wait(api, seed["job"])["status"] == "complete"
        sheet = Workbook()
        sheet.active.title = "Synthetic test"
        sheet.active["A1"] = "Workbook selection test fixture"
        buffer = BytesIO()
        sheet.save(buffer)
        uploaded = api.post("/api/files/upload", files={
            "uploads": ("synthetic-selection-test.xlsx", buffer.getvalue()),
        }).json()
        assert wait(api, uploaded["job"])["status"] == "complete"
        alternate = uploaded["files"][0]
        assert not next(row for row in api.get("/api/files").json() if row["id"] == alternate)["active"]
        assert {row["name"] for row in api.get("/api/state").json()["snapshot"]["sheets"]} == {PRIMARY_DATASET}
        switch = api.post(f"/api/files/{alternate}/active", json={"active": True}).json()
        assert wait(api, switch["job"])["status"] == "complete"
        assert {row["name"] for row in api.get("/api/state").json()["snapshot"]["sheets"]} == {"synthetic-selection-test.xlsx"}
