from os import environ
from pathlib import Path
from time import sleep

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.assistant import availability, configure_environment
from backend.sources import PRIMARY_DATASET, STARTER_SOURCES


ROOT = Path(__file__).resolve().parents[1]


def test_gemini_key_loads_from_dotenv_and_uses_default_model(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text("GEMINI_API_KEY=local-test-key\n", encoding="utf-8")
    for name in ("KIESIS_GEMINI_KEY", "GEMINI_API_KEY", "KIESIS_GEMINI_MODEL", "GEMINI_MODEL"):
        monkeypatch.delenv(name, raising=False)

    configure_environment(env_file)

    assert environ["KIESIS_GEMINI_KEY"] == "local-test-key"
    assert environ["KIESIS_GEMINI_MODEL"] == "gemini-2.5-flash"
    assert availability()["gemini"] is True
    with client(tmp_path) as api:
        api.get("/")
        assert api.get("/api/assistant/settings").json()["gemini"] is True


def client(directory):
    return TestClient(create_app(directory, ROOT), base_url="http://localhost")


def wait(client, job):
    for _ in range(300):
        state = client.get(f"/api/audits/{job}").json()
        if state["status"] in {"complete", "failed", "superseded"}:
            return state
        sleep(0.04)
    raise AssertionError("Audit timed out")


def test_seed_versions_sse_and_restart(tmp_path):
    with client(tmp_path) as api:
        assert api.get("/api/files").status_code == 401
        api.get("/")
        assert api.post("/api/audits/run", headers={"Origin": "http://foreign.invalid"}).status_code == 403
        report = api.post("/api/files/seed").json()
        assert wait(api, report["job"])["status"] == "complete"
        assert "Reading spreadsheet" in api.get(f"/api/audits/{report['job']}/progress").text
        files = api.get("/api/files").json()
        assert {file["name"] for file in files} == set(STARTER_SOURCES)
        assert [file["name"] for file in files if file["role"] == "dataset" and file["active"]] == [PRIMARY_DATASET]
        assert len({row["report_group"] for row in files if row["role"] == "historical audit"}) == 1
        assert len(api.get("/api/manuscript/versions").json()) == 1
        assert api.get("/api/search", params={"q": "paired samples t-test"}).json()
        again = api.post("/api/files/seed").json()
        assert again["files"] == report["files"]
        assert wait(api, again["job"])["status"] == "complete"
    with client(tmp_path) as api:
        api.get("/")
        assert len(api.get("/api/files").json()) == len(STARTER_SOURCES)
        assert api.get("/api/state").json()["audit"] == again["job"]


def test_failed_source_is_retryable_and_can_be_archived(tmp_path):
    with client(tmp_path) as api:
        api.get("/")
        unknown = api.post("/api/files/upload", files={"uploads": ("unknown.docx", b"invalid")})
        assert unknown.status_code == 400
        report = api.post("/api/files/upload", data={"role": "manuscript"},
                          files={"uploads": ("damaged.docx", b"invalid")}).json()
        assert wait(api, report["job"])["status"] == "failed"
        retry = api.post("/api/audits/run").json()
        assert wait(api, retry["job"])["status"] == "failed"
        archived = api.post(f"/api/files/{report['files'][0]}/active", json={"active": False}).json()
        assert wait(api, archived["job"])["status"] == "complete"
