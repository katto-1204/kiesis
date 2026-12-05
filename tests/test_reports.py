from io import BytesIO

from docx import Document
from openpyxl import load_workbook
from pypdf import PdfReader

from test_foundation import client, wait


def test_real_reports_and_defense_gate(tmp_path):
    with client(tmp_path) as api:
        api.get("/")
        job = api.post("/api/files/seed").json()["job"]
        assert wait(api, job)["status"] == "complete"
        assert api.post("/api/reports/generate", json={"kind": "defense", "format": "pdf", "final": True}).status_code == 409
        assert not api.get("/api/defense").json()["ready"]
        payloads = {}
        for format in ("docx", "pdf", "xlsx", "csv"):
            report = api.post("/api/reports/generate", json={"kind": "statistics", "format": format})
            assert report.status_code == 201, report.text
            response = api.get(report.json()["download"])
            assert response.status_code == 200
            payloads[format] = BytesIO(response.content)
        document = Document(payloads["docx"])
        assert len(document.tables) == 6
        assert "Provisional" in "\n".join(row.text for row in document.paragraphs)
        pages = PdfReader(payloads["pdf"]).pages
        assert pages and "Provisional" in "".join(page.extract_text() for page in pages)
        workbook = load_workbook(payloads["xlsx"], data_only=True)
        assert workbook["Table 5"]["B2"].value == 8
        assert workbook["Table 5"]["B3"].value == 7
        assert "Matched morning" in payloads["csv"].getvalue().decode("utf-8-sig") or \
            "PM" in payloads["csv"].getvalue().decode("utf-8-sig")
        for format in ("png", "svg"):
            response = api.post("/api/reports/generate", json={"kind": "figure", "format": format})
            assert response.status_code == 201, response.text
            picture = api.get(response.json()["download"]).content
            assert picture.startswith(b"\x89PNG") if format == "png" else b"<svg" in picture
