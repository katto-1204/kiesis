from io import BytesIO

from docx import Document
from pytest import approx

from test_foundation import client, wait


def test_reference_statistics_and_correction(tmp_path):
    with client(tmp_path) as api:
        api.get("/")
        job = api.post("/api/files/seed").json()["job"]
        assert wait(api, job)["status"] == "complete"
        data = api.get("/api/statistics/results").json()
        original = data["results"]
        assert original["status"] == "Provisional"
        assert original["paired"]["PCA"]["t"] == approx(2.918, abs=0.001)
        assert original["paired"]["PCA"]["p"] == approx(0.0224, abs=0.0001)
        assert original["paired"]["PCA"]["ci_low"] == approx(0.155973, abs=0.00001)
        assert original["paired"]["PCA"]["ci_high"] == approx(1.489585, abs=0.00001)
        assert original["paired"]["PCA"]["holm_p"] == approx(0.044824, abs=0.00001)
        assert original["paired"]["MCA"]["t"] == approx(2.955, abs=0.001)
        assert original["paired"]["MCA"]["p"] == approx(0.0255, abs=0.0001)
        assert original["paired"]["MCA"]["holm_p"] == approx(0.044824, abs=0.00001)
        assert original["paired"]["MCA"]["excluded"] == [{"stall": 4, "reason": "PM: Above range"}]
        assert api.post("/api/statistics/run?final=true").status_code == 409
        document = Document()
        document.add_paragraph("Synthetic test fixture: a corrected source value for an isolated regression test.")
        blob = BytesIO()
        document.save(blob)
        imported = api.post("/api/evidence/upload", data={"role": "laboratory evidence"},
                            files={"uploads": ("synthetic-test-evidence.docx", blob.getvalue())}).json()
        assert wait(api, imported["job"])["status"] == "complete"
        command = {"kind": "plate_correction", "target": "S1/AM/PCA/D3/R1", "note": "Synthetic fixture approval",
                   "value": {"count": 195}, "evidence": [{"file": imported["files"][0], "locator": "p:1"}]}
        assert api.post("/api/decisions", json=command | {"audit": job}).status_code == 409
        approved = api.post("/api/decisions", json=command | {"audit": imported["job"]}).json()
        assert wait(api, approved["job"])["status"] == "complete"
        newer = api.get("/api/statistics/results").json()["results"]
        assert newer["dataset_hash"] != original["dataset_hash"]
        assert newer["paired"]["PCA"]["t"] != original["paired"]["PCA"]["t"]
        assert api.get("/api/statistics/history").json()[0]["id"] == approved["job"]
        plate = next(item for item in api.get("/api/laboratory/plates").json() if item["id"] == command["target"])
        assert plate["count"] == 195
        assert {item["original"] for item in plate["observations"]} == {192}


def test_scientific_approval_dependency_and_invalidation(tmp_path):
    with client(tmp_path) as api:
        api.get("/")
        seed = api.post("/api/files/seed").json()
        assert wait(api, seed["job"])["status"] == "complete"
        upload = api.post("/api/evidence/upload", data={"role": "laboratory evidence"},
                          files={"uploads": ("synthetic-approval-fixture.txt", b"Synthetic evidence for software approval tests.")}).json()
        current = upload["job"]
        assert wait(api, current)["status"] == "complete"

        def approve(kind, target, value=None):
            nonlocal current
            result = api.post("/api/decisions", json={"audit": current, "kind": kind, "target": target,
                              "note": "Synthetic gate test only.", "value": value or {},
                              "evidence": [{"file": upload["files"][0], "locator": "p:1"}]})
            assert result.status_code == 202, result.text
            current = result.json()["job"]
            assert wait(api, current)["status"] == "complete"

        for name, value in (
            ("plate-inventory", {"includes_controls": "no", "allocation": "Synthetic reconciliation fixture"}),
            ("controls", None),
            ("lab-policy", {"PCA": [25, 250], "MCA": [15, 150], "volume_ml": 1.0, "dilution_basis": "Synthetic workbook calculation fixture"}),
            ("above-range-mca", None),
            ("laboratory-validation", None),
        ):
            approve("scientific", name, value)
        approve("dataset", "analysis")
        approve("analysis_plan", "paired", {"alpha": 0.05, "multiplicity": "holm", "endpoints": ["PCA", "MCA"],
                                           "unquantified": "complete pairs with separate disclosure",
                                           "correlation_aggregation": "matched log mean"})
        assert api.get("/api/statistics/results").json()["results"]["status"] == "Approved"
        assert api.post("/api/reports/generate", json={"kind": "defense", "format": "pdf", "final": True}).status_code == 409
        approve("plate_correction", "S1/AM/PCA/D1/R1", {"count": "TFTC"})
        result = api.get("/api/statistics/results").json()["results"]
        assert result["status"] == "Provisional"
        assert not result["lab_approved"] and not result["data_approved"]
