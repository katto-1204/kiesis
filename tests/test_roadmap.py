from io import BytesIO

from docx import Document

from test_foundation import client, wait


def test_revised_manuscript_and_offline_roadmap(tmp_path):
    with client(tmp_path) as api:
        api.get("/")
        job = api.post("/api/files/seed").json()["job"]
        assert wait(api, job)["status"] == "complete"
        first = api.get("/api/roadmap").json()
        assert first["next"] == "LAB-001"
        assert any(task["id"] == "statistics" and task["status"] == "Blocked" for task in first["tasks"])
        assert any(task["id"] == "rrl" and task["status"] == "Actionable" for task in first["tasks"])
        answer = api.post("/api/assistant/ask", json={"question": "What should I fix next?"}).json()
        assert answer["task"] == "LAB-001" and answer["sources"]
        panel = api.post("/api/assistant/ask", json={
            "question": "What might panelists ask?", "context": "Statistics",
        }).json()
        assert panel["context"] == "Statistics"
        assert "Possible panel questions to prepare for" in panel["answer"]
        assert "completed sample count differ" in panel["answer"]
        assert panel["sources"] and panel["proposals"] == []
        assert not first["defense_ready"]
        waiting = api.post("/api/decisions", json={"audit": job, "kind": "task", "target": "LAB-001",
                           "state": "awaiting_evidence", "note": "Waiting for original laboratory log."}).json()
        assert wait(api, waiting["job"])["status"] == "complete"
        after_wait = api.get("/api/roadmap").json()
        assert after_wait["next"] != "LAB-001"
        assert next(task for task in after_wait["tasks"] if task["id"] == "LAB-001")["status"] == "Awaiting evidence"
        before = api.get("/api/manuscript/versions").json()[0]["id"]
        manuscript = Document()
        manuscript.add_heading("Abstract", 1)
        manuscript.add_paragraph("We collected 16 samples, matched by stall, and used a paired samples t-test.")
        manuscript.add_heading("Methodology", 1)
        manuscript.add_paragraph("The original proposal targeted 66 pork samples. One round at eight stalls was completed.")
        blob = BytesIO()
        manuscript.save(blob)
        uploading = api.post("/api/files/upload", data={"role": "manuscript"},
                             files={"uploads": ("synthetic-revised-thesis.docx", blob.getvalue())}).json()
        assert wait(api, uploading["job"])["status"] == "complete"
        findings = {item["id"]: item for item in api.get("/api/issues").json()}
        assert findings["MAN-001"]["status"] == "resolved"
        assert findings["MAN-005"]["status"] == "resolved"
        assert findings["LAB-001"]["status"] == "open"
        diff = api.get("/api/manuscript/compare", params={"before": before, "after": uploading["files"][0]}).json()
        assert diff and any(item["after"] for item in diff)
