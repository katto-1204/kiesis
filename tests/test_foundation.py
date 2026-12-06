import json
from os import environ
from pathlib import Path
from time import sleep

import httpx

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.assistant import availability, configure_environment, extract_gemini_text, gemini_http_error, semantic, workspace_summary
from backend.sources import PRIMARY_DATASET, STARTER_SOURCES


ROOT = Path(__file__).resolve().parents[1]


def test_gemini_key_loads_from_dotenv_and_uses_default_model(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text("GEMINI_API_KEY=local-test-key\nGEMINI_MODEL=\n", encoding="utf-8")
    for name in ("KIESIS_GEMINI_KEY", "GEMINI_API_KEY", "KIESIS_GEMINI_MODEL", "GEMINI_MODEL"):
        monkeypatch.delenv(name, raising=False)

    configure_environment(env_file)

    assert environ["KIESIS_GEMINI_KEY"] == "local-test-key"
    assert environ["KIESIS_GEMINI_MODEL"] == "gemini-3.5-flash-lite"
    assert availability()["gemini"] is True
    with client(tmp_path) as api:
        api.get("/")
        assert api.get("/api/assistant/settings").json()["gemini"] is True


def test_extract_gemini_text_skips_thought_parts_and_strips_fences():
    payload = {"candidates": [{"content": {"parts": [
        {"text": "internal thought", "thought": True},
        {"text": "```json\n{\"answer\":\"Ok\",\"sources\":[],\"proposals\":[]}\n```"},
    ]}}]}
    assert json.loads(extract_gemini_text(payload))["answer"] == "Ok"


def test_ai_answer_includes_references_and_guided_actions(tmp_path, monkeypatch):
    import backend.app

    def fake_semantic(*_args):
        return "Reconcile the 256 recorded plates against the 320 reported total.", [], []

    monkeypatch.setattr(backend.app, "semantic", fake_semantic)
    with client(tmp_path) as api:
        api.get("/")
        job = api.post("/api/files/seed").json()["job"]
        assert wait(api, job)["status"] == "complete"
        response = api.post("/api/assistant/ask", json={
            "question": "What should I fix next for my laboratory plates?",
            "provider": "gemini",
            "consent": True,
            "context": "Overview",
        })
    assert response.status_code == 200
    body = response.json()
    assert body["sources"], "AI answers should include clickable project references"
    assert any(src["title"] == "eto muna.docx" and src["locator"].startswith(("p:", "t:")) for src in body["sources"])
    assert body["actions"], "AI answers should include guided action buttons"
    assert any(action.get("page") == "Dataset" for action in body["actions"])
    assert any(action.get("page") == "Roadmap" for action in body["actions"])


def test_gemini_error_is_actionable_without_leaking_key(tmp_path, monkeypatch):
    monkeypatch.setenv("KIESIS_GEMINI_KEY", "synthetic-test-secret")
    response = httpx.Response(403, json={"error": {"message": "API key synthetic-test-secret is blocked"}})

    message = gemini_http_error(response)

    assert "API key or its project permissions" in message
    assert "HTTP 403" in message
    assert "synthetic-test-secret" not in message


def test_assistant_exposes_gemini_http_error(tmp_path, monkeypatch):
    import backend.app

    def reject_request(*_args):
        request = httpx.Request("POST", "https://generativelanguage.googleapis.com")
        response = httpx.Response(403, json={"error": {"message": "Key is blocked"}}, request=request)
        raise httpx.HTTPStatusError("Forbidden", request=request, response=response)

    monkeypatch.setattr(backend.app, "semantic", reject_request)
    with client(tmp_path) as api:
        api.get("/")
        response = api.post("/api/assistant/ask", json={
            "question": "What might panelists ask?",
            "provider": "gemini",
            "consent": True,
        })

    assert response.status_code == 502
    assert "Gemini rejected the API key" in response.json()["detail"]


def test_statistics_screen_question_without_attachment_uses_builtin_guide(tmp_path, monkeypatch):
    import backend.app

    def reject_semantic(*_args):
        raise AssertionError("A UI-only explanation should not call an AI provider.")

    monkeypatch.setattr(backend.app, "semantic", reject_semantic)
    with client(tmp_path) as api:
        api.get("/")
        response = api.post("/api/assistant/ask", json={
            "question": "Explain the Statistics screen",
            "context": "Statistics",
            "provider": "gemini",
        })

    assert response.status_code == 200
    result = response.json()
    assert result["provider"] == "screen-guide"
    assert not result["sources"]
    assert "each line joins one stall's morning and afternoon values" in result["answer"]
    assert "No attachment is selected" in result["answer"]


def test_semantic_prompt_uses_screen_context_and_requires_grounded_direct_answers(monkeypatch):
    from backend import assistant

    captured = {}

    class Response:
        def raise_for_status(self):
            return None

        def json(self):
            return {"message": {"content": json.dumps({
                "answer": "Possible panel questions [1].",
                "sources": [1],
                "proposals": [],
            })}}

    class Client:
        def __init__(self, **_kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def post(self, _url, **kwargs):
            captured.update(kwargs["json"])
            return Response()

    monkeypatch.setenv("KIESIS_OLLAMA_MODEL", "test-model")
    monkeypatch.setattr(assistant.httpx, "Client", Client)
    references = [{"title": "Methodology", "text": "The proposal describes a planned sample count."}]

    answer, sources, proposals = semantic("ollama", "What might panelists ask?", references, False, "Statistics")

    assert answer == "Possible panel questions [1]."
    assert sources == references
    assert proposals == []
    assert json.loads(captured["messages"][1]["content"])["current_screen"] == "Statistics"
    system_prompt = captured["messages"][0]["content"]
    assert "Answer the user's exact question first" in system_prompt
    assert "Never invent sample counts" in system_prompt
    assert "Return proposals only when the user explicitly asks" in system_prompt
    user_prompt = json.loads(captured["messages"][1]["content"])
    assert user_prompt["screen_help"].startswith("Statistics compares morning and afternoon")
    assert user_prompt["attachment_selected"] is False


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
