from contextlib import asynccontextmanager
from pathlib import Path
from mimetypes import add_type
from urllib.parse import urlsplit
from difflib import SequenceMatcher
from typing import Literal
import asyncio
import hmac
import os
import re
import secrets

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
import httpx

from .assistant import (availability, gemini_http_error, guided_actions, is_screen_question, local_answer,
                        screen_explanation, semantic, workspace_summary)
from .audit import audit_workspace
from .backup import MAX_BACKUP, backup, restore
from .decisions import DecisionRequest, record
from .references import public_metadata
from .reports import MEDIA, ReportRequest, defense, discussion, render

from .jobs import Jobs
from .profile import PROFILE
from .sources import MAX_FILE, PRIMARY_DATASET, STARTER_SOURCES, EVIDENCE_ROLES, ROLES, identify
from .store import Store, dumps, now, uid, unpack


ROOT = Path(__file__).resolve().parent.parent
TERMINAL = {"failed", "complete", "superseded"}


def problem(message, status=400):
    return HTTPException(status_code=status, detail=message)


def found(row, message="This record no longer exists."):
    if row is None:
        raise problem(message, 404)
    return row


class ActiveFile(BaseModel):
    active: bool


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=1500)
    provider: str = "offline"
    consent: bool = False
    attachment: str | None = None
    context: Literal["Overview", "Roadmap", "Manuscript", "Dataset", "Statistics", "Ask KIESIS", "Workspace"] = "Ask KIESIS"


class LookupRequest(BaseModel):
    doi: str = Field(min_length=8, max_length=320)
    provider: str = "crossref"
    consent: bool = False


def create_app(directory=None, workspace=ROOT, analyze=None):
    workspace = Path(workspace)
    store = Store(directory or os.environ.get("KIESIS_DATA", ROOT / "data"))
    jobs = Jobs(store, analyze or audit_workspace)
    session = secrets.token_urlsafe(32)

    @asynccontextmanager
    async def lifespan(_app):
        with store.lock, store.open() as connection:
            initial_job = jobs.queue(connection) if jobs.select_dataset_for_legacy_workspace(connection) else None
        if initial_job:
            jobs.submit(initial_job)
        yield
        jobs.pool.shutdown(wait=True)

    app = FastAPI(title="KIESIS", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.store = store
    app.state.jobs = jobs

    @app.middleware("http")
    async def loopback(request: Request, call_next):
        host = request.url.hostname
        if host not in {"127.0.0.1", "localhost", "::1"}:
            return JSONResponse({"detail": "Open KIESIS on the local PC."}, status_code=403)
        origin = request.headers.get("origin")
        if origin and urlsplit(origin).netloc != request.url.netloc:
            return JSONResponse({"detail": "Open the KIESIS window to submit this request."}, status_code=403)
        if request.url.path.startswith("/api/"):
            if request.headers.get("sec-fetch-site") in {"cross-site", "same-site"}:
                return JSONResponse({"detail": "Open KIESIS directly."}, status_code=403)
            if not hmac.compare_digest(request.cookies.get("kiesis", ""), session):
                if request.url.path != "/api/session":
                    return JSONResponse({"detail": "Reload KIESIS to reconnect."}, status_code=401)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/api/session")
    def start_session():
        response = JSONResponse({"connected": True})
        response.set_cookie("kiesis", session, httponly=True, samesite="strict")
        return response

    @app.get("/api/profile")
    def profile():
        return PROFILE | {
            "seed_available": all((workspace / name).is_file() for name in STARTER_SOURCES),
            "starter_dataset": PRIMARY_DATASET,
            "roles": sorted(ROLES),
        }

    @app.get("/api/files")
    def files():
        with store.open() as connection:
            return store.files(connection)

    @app.get("/api/manuscript/versions")
    def versions():
        return [file for file in files() if file["role"] == "manuscript"]

    @app.get("/api/manuscript/compare")
    def compare_versions(before: str, after: str):
        a, b = source(before), source(after)
        if any(file["role"] != "manuscript" or not file["extraction"] for file in (a, b)):
            raise problem("Choose two readable manuscript versions.")
        left, right = (file["extraction"]["passages"] for file in (a, b))
        comparison = SequenceMatcher(None, [item["text"] for item in left], [item["text"] for item in right], autojunk=False)
        return [{"kind": op, "before": [item | {"file": before} for item in left[i:j]],
                 "after": [item | {"file": after} for item in right[k:l]]}
                for op, i, j, k, l in comparison.get_opcodes() if op != "equal"]

    @app.post("/api/files/seed", status_code=202)
    def seed():
        try:
            with store.lock, store.open() as connection:
                file_ids = jobs.seed(connection, workspace)
                job = jobs.queue(connection)
        except ValueError as exc:
            raise problem(str(exc)) from exc
        jobs.submit(job)
        return {"files": file_ids, "job": job}

    @app.post("/api/files/upload", status_code=202)
    @app.post("/api/evidence/upload", status_code=202)
    async def upload(request: Request, uploads: list[UploadFile] = File(...), role: str = Form("")):
        if len(uploads) > 12:
            raise problem("Import at most 12 files in a batch.")
        evidence_only = request.url.path == "/api/evidence/upload"
        ready = []
        total = 0
        for file in uploads:
            data = await file.read(MAX_FILE + 1)
            total += len(data)
            if not data or len(data) > MAX_FILE or total > MAX_FILE * 2:
                raise problem("The upload exceeds the size limit or contains an empty file.", 413)
            name = file.filename or ""
            category = role or identify(name)
            if category not in (EVIDENCE_ROLES if evidence_only else ROLES):
                raise problem(f"Choose a source role for {name or 'this file'}.")
            ready.append((name, category, data))
        if sum(item[1] == "manuscript" for item in ready) > 1:
            raise problem("Import one manuscript revision at a time.")
        try:
            with store.lock, store.open() as connection:
                file_ids = [jobs.register(connection, *item) for item in ready]
                job = jobs.queue(connection)
        except ValueError as exc:
            raise problem(str(exc)) from exc
        jobs.submit(job)
        return {"files": file_ids, "job": job}

    @app.post("/api/files/{file_id}/active", status_code=202)
    def activate(file_id: str, change: ActiveFile):
        with store.lock, store.open() as connection:
            file = found(connection.execute("SELECT * FROM files WHERE id=?", (file_id,)).fetchone())
            if change.active and file["role"] in {"manuscript", "dataset"}:
                connection.execute("UPDATE files SET active=0 WHERE role=?", (file["role"],))
            connection.execute("UPDATE files SET active=? WHERE id=?", (change.active, file_id))
            store.event(connection, "Activated source" if change.active else "Archived source", file["name"])
            job = jobs.queue(connection)
        jobs.submit(job)
        return {"job": job}

    @app.get("/api/files/{file_id}")
    def source(file_id: str):
        with store.open() as connection:
            row = dict(found(connection.execute("SELECT * FROM files WHERE id=?", (file_id,)).fetchone()))
        return row | {"extraction": unpack(row["extraction"])}

    @app.get("/api/files/{file_id}/original")
    def original(file_id: str, preview: bool = False):
        data = source(file_id)
        suffix = Path(data["name"]).suffix.casefold()
        inline = preview and suffix in {".pdf", ".png", ".jpg", ".jpeg", ".webp"}
        return FileResponse(store.blob(data["sha"]), filename=data["name"],
                            media_type="application/pdf" if inline and suffix == ".pdf" else None,
                            content_disposition_type="inline" if inline else "attachment")

    @app.post("/api/audits/run", status_code=202)
    @app.post("/api/datasets/validate", status_code=202)
    @app.post("/api/cfu/recalculate", status_code=202)
    def audit():
        with store.lock, store.open() as connection:
            job = jobs.queue(connection)
        jobs.submit(job)
        return {"job": job}

    @app.get("/api/audits/{job_id}")
    def get_audit(job_id: str):
        with store.open() as connection:
            row = dict(found(connection.execute("SELECT * FROM jobs WHERE id=?", (job_id,)).fetchone()))
        return {key: value for key, value in row.items() if key != "snapshot"}

    @app.get("/api/audits/{job_id}/findings")
    def findings(job_id: str):
        with store.open() as connection:
            row = found(connection.execute("SELECT snapshot FROM jobs WHERE id=?", (job_id,)).fetchone())
        return unpack(row["snapshot"], {}).get("issues", [])

    @app.get("/api/audits/{job_id}/progress")
    async def stream(job_id: str, request: Request):
        get_audit(job_id)

        async def events():
            last = request.headers.get("last-event-id", "0")
            sequence = int(last) if last.isdecimal() else 0
            for attempt in range(900):
                if await request.is_disconnected():
                    return
                with store.open() as connection:
                    changes = [dict(row) for row in connection.execute(
                        "SELECT * FROM job_events WHERE job_id=? AND sequence>? ORDER BY sequence", (job_id, sequence)
                    )]
                for event in changes:
                    sequence = event["sequence"]
                    yield f"id: {sequence}\ndata: {dumps(event)}\n\n"
                    if event["status"] in TERMINAL:
                        return
                await asyncio.sleep(0.25)
        return StreamingResponse(events(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"})

    @app.get("/api/state")
    def state():
        with store.open() as connection:
            latest = store.latest(connection)
            job = connection.execute(
                "SELECT id,status,stage,sequence,error AS error FROM jobs ORDER BY rowid DESC LIMIT 1"
            ).fetchone()
            current = jobs.basis(store.files(connection, active=True), store.decisions(connection))
            history = [dict(row) for row in connection.execute("SELECT * FROM activity ORDER BY id DESC LIMIT 25")]
        return {"snapshot": latest["snapshot"] if latest else {}, "audit": latest["id"] if latest else None,
                "stale": latest is not None and current != latest["input_hash"],
                "job": dict(job) if job else None, "activity": history}

    @app.get("/api/search")
    def search(q: str = ""):
        with store.open() as connection:
            return jobs.search(connection, q[:300])

    @app.get("/api/decisions")
    def decisions():
        with store.open() as connection:
            return store.decisions(connection)

    @app.post("/api/decisions", status_code=202)
    @app.post("/api/datasets/approve", status_code=202)
    @app.post("/api/laboratory/verify", status_code=202)
    def decide(request: DecisionRequest):
        try:
            with store.lock, store.open() as connection:
                latest = store.latest(connection)
                basis = jobs.basis(store.files(connection, active=True), store.decisions(connection))
                decision = record(store, connection, request, latest, basis)
                job = jobs.queue(connection)
        except ValueError as exc:
            raise problem(str(exc), 409) from exc
        jobs.submit(job)
        return {"id": decision, "job": job}

    @app.get("/api/datasets")
    def get_datasets():
        result = state()["snapshot"]
        return {key: result.get(key) for key in ("sheets", "scope", "field")}

    @app.get("/api/laboratory/plates")
    def get_plates():
        return state()["snapshot"].get("plates", [])

    @app.get("/api/laboratory/reconciliation")
    def get_reconciliation():
        laboratory = state()["snapshot"].get("laboratory", {})
        return laboratory.get("inventory", {})

    @app.get("/api/statistics/results")
    def statistical_results():
        data = state()
        return {"audit": data["audit"], "stale": data["stale"], "results": data["snapshot"].get("statistics")}

    @app.post("/api/statistics/run", status_code=202)
    def run_statistics(final: bool = False):
        data = state()
        if not data["snapshot"].get("statistics", {}).get("samples"):
            raise problem("Import analysis data first.", 409)
        if final and (data["stale"] or data["snapshot"]["statistics"]["status"] != "Approved"):
            raise problem("Finalize the laboratory review, dataset, and analysis plan first.", 409)
        return audit()

    @app.get("/api/statistics/history")
    def statistics_history():
        with store.open() as connection:
            rows = connection.execute(
                """SELECT id,updated,input_hash,active,json_extract(snapshot,'$.statistics.status') AS analysis_status
                FROM jobs WHERE status='complete' AND json_extract(snapshot,'$.statistics.samples[0].id') IS NOT NULL
                ORDER BY rowid DESC LIMIT 40"""
            )
            return [dict(row) for row in rows]

    @app.get("/api/statistics/history/{job_id}")
    def past_analysis(job_id: str):
        with store.open() as connection:
            row = found(connection.execute("SELECT snapshot,active FROM jobs WHERE id=? AND status='complete'",
                                           (job_id,)).fetchone())
        results = found(unpack(row["snapshot"], {}).get("statistics"))
        return {"results": results, "current": bool(row["active"])}

    @app.get("/api/issues")
    def issue_list():
        return state()["snapshot"].get("issues", [])

    @app.post("/api/issues/{issue_id}/recheck", status_code=202)
    def recheck(issue_id: str):
        found(next((item for item in issue_list() if item["id"] == issue_id), None))
        return audit()

    @app.post("/api/issues/{issue_id}/resolve", status_code=202)
    def resolve(issue_id: str, request: DecisionRequest):
        issue = found(next((item for item in issue_list() if item["id"] == issue_id), None))
        if not issue["decision"] or issue["decision"] != request.target or request.kind != "scientific":
            raise problem("Submit corrected evidence or a revised manuscript, then recheck this finding.", 409)
        return decide(request)

    @app.get("/api/alignment")
    def alignment():
        return state()["snapshot"].get("alignment", [])

    @app.get("/api/roadmap")
    @app.get("/api/progress")
    def roadmap():
        return state()["snapshot"].get("roadmap", {})

    @app.get("/api/roadmap/next-action")
    def next_action():
        data = roadmap()
        return next((task for task in data.get("tasks", []) if task["id"] == data.get("next")), None)

    @app.post("/api/references/verify")
    def reference_lookup(request: LookupRequest):
        if not request.consent:
            raise problem("Confirm that you want to send this public DOI to the selected metadata service.")
        try:
            result = public_metadata(request.provider, request.doi.strip())
        except ValueError as exc:
            raise problem(str(exc)) from exc
        except (httpx.HTTPError, KeyError, TypeError) as exc:
            raise problem("The metadata service could not verify this DOI. Claim support remains pending.", 502) from exc
        return {"status": "Metadata retrieved", "provider": request.provider, "claim": "Claim support pending", "metadata": result}

    @app.get("/api/assistant/settings")
    def assistant_settings():
        return availability()

    @app.get("/api/assistant/history")
    def assistant_history():
        with store.open() as connection:
            row = connection.execute("SELECT value FROM settings WHERE key='assistant_history'").fetchone()
        return unpack(row["value"], []) if row else []

    @app.post("/api/assistant/ask")
    def ask(request: AskRequest):
        question = request.question.strip()
        if len(question) < 3:
            raise problem("Enter a question before asking KIESIS.")
        data = state()
        screen_question = not request.attachment and is_screen_question(question)
        if screen_question:
            retrieved = []
        else:
            with store.open() as connection:
                retrieved = jobs.search(connection, question)
                active_files = {row["id"]: row for row in store.files(connection, active=True)}
            manuscript_id = data["snapshot"].get("manuscript")
            manuscript_file = source(manuscript_id) if manuscript_id else None
            manuscript_passages = {p["id"]: p for p in (manuscript_file or {}).get("extraction", {}).get("passages", [])}
            wants_historical = bool(re.search(r"alignment scan|historical|previous (?:thesis )?review|57/100", question, re.I))
            if not wants_historical:
                retrieved = [item for item in retrieved
                             if (active_files.get(item.get("file")) or {}).get("role") != "historical audit"]
            role_rank = {"manuscript": 0, "dataset": 1, "laboratory evidence": 1, "field evidence": 1,
                         "literature": 2, "historical audit": 3}
            retrieved.sort(key=lambda item: (
                0 if item.get("file") == manuscript_id else 1,
                role_rank.get((active_files.get(item.get("file")) or {}).get("role", ""), 2),
            ))
            for item in retrieved:
                role = (active_files.get(item.get("file")) or {}).get("role")
                if role == "historical audit" and "(historical alignment scan)" not in (item.get("title") or ""):
                    item["title"] = f"{item.get('title') or 'Alignment scan'} (historical alignment scan)"
            if manuscript_id and manuscript_passages and data["snapshot"].get("issues"):
                existing = {(item.get("file"), item.get("locator")) for item in retrieved}
                manuscript_refs = []
                severity_rank = {"critical": 0, "major": 1, "warning": 2}
                ordered_manuscript = sorted(
                    [f for f in data["snapshot"]["issues"] if f.get("status") != "resolved" and f["id"].startswith("MAN-")],
                    key=lambda item: (severity_rank.get(item.get("severity", ""), 3), item["id"]),
                )
                for finding in ordered_manuscript:
                    for ref in finding.get("evidence", []):
                        if ref["file"] == manuscript_id and ref["locator"] in manuscript_passages and (ref["file"], ref["locator"]) not in existing:
                            passage = manuscript_passages[ref["locator"]]
                            manuscript_refs.append({
                                "file": manuscript_id, "locator": ref["locator"],
                                "title": manuscript_file["name"],
                                "section": f"{passage['section']} · {finding['title']}",
                                "text": passage["text"][:420] + (" …" if len(passage["text"]) > 420 else ""),
                            })
                            existing.add((ref["file"], ref["locator"]))
                            break
                    if len(manuscript_refs) >= 6:
                        break
                if manuscript_refs:
                    asks_lacking = bool(re.search(
                        r"\b(lack|missing|wrong|error|issue|fix|next|manuscript|thesis|revise|weak|gap|problem|audit|improve|conflict|align|section|part|work on)\b",
                        question, re.I,
                    ))
                    if asks_lacking or not any(item.get("file") == manuscript_id for item in retrieved[:2]):
                        retrieved = (manuscript_refs + retrieved)[:8]
        if request.attachment and not screen_question:
            file = source(request.attachment)
            if file["role"] == "dataset" and not file["active"]:
                raise problem("Choose the workbook currently used for analysis.")
            if not file["extraction"]:
                raise problem("The attachment is awaiting extraction.")
            retrieved = [{"file": file["id"], "locator": row["id"], "title": file["name"],
                          "text": row["text"][:800] + (" …" if len(row["text"]) > 800 else "")}
                         for row in file["extraction"]["passages"][:4]] + retrieved
        proposals, task = [], None
        response_provider = request.provider
        if screen_question:
            answer, sources, task = screen_explanation(request.context), [], None
            response_provider = "screen-guide"
        elif request.provider == "offline":
            answer, sources, task = local_answer(question, data["snapshot"], retrieved, request.context)
        else:
            if len(retrieved) < 2 and data["snapshot"].get("issues"):
                existing = {(item.get("file"), item.get("locator")) for item in retrieved}
                for item in data["snapshot"]["issues"]:
                    if item.get("status") == "resolved" or item.get("severity") not in {"critical", "major"}:
                        continue
                    for ref in item.get("evidence", [])[:1]:
                        if (ref["file"], ref["locator"]) not in existing:
                            retrieved.append(ref | {"title": item["title"], "text": f"{item['actual']} {item['action']}"})
                            existing.add((ref["file"], ref["locator"]))
                    if len(retrieved) >= 4:
                        break
            try:
                answer, sources, proposals = semantic(request.provider, question, retrieved, request.consent,
                                                      request.context, bool(request.attachment),
                                                      workspace_summary(data["snapshot"], manuscript_file))
                if not sources and retrieved:
                    sources = retrieved[:5]
                elif manuscript_id and not any(item.get("file") == manuscript_id for item in sources):
                    manuscript_hits = [item for item in retrieved if item.get("file") == manuscript_id][:3]
                    if manuscript_hits:
                        sources = manuscript_hits + sources[:2]
                if not task:
                    _, _, task = local_answer(question, data["snapshot"], retrieved, request.context)
            except ValueError as exc:
                raise problem(str(exc)) from exc
            except httpx.HTTPStatusError as exc:
                message = (gemini_http_error(exc.response) if request.provider == "gemini" else
                           f"{request.provider.title()} returned HTTP {exc.response.status_code}. Check its configuration.")
                raise problem(message, 502) from exc
            except httpx.TimeoutException as exc:
                raise problem(f"{request.provider.title()} timed out. Check your connection and retry.", 502) from exc
            except httpx.RequestError as exc:
                raise problem(f"Could not connect to {request.provider.title()}. Check your connection and retry.", 502) from exc
            except (KeyError, IndexError, TypeError) as exc:
                message = ("Gemini returned an unexpected response. Check the configured model and retry."
                           if request.provider == "gemini" else
                           f"{request.provider.title()} returned an unexpected response.")
                raise problem(message, 502) from exc
        actions = [] if screen_question else guided_actions(question, data["snapshot"], request.context, task)
        output = {"id": uid(), "created": now(), "question": question, "answer": answer, "sources": sources,
                  "task": task, "actions": actions, "proposals": proposals, "provider": response_provider,
                  "context": request.context, "audit": data["audit"], "stale": data["stale"]}
        with store.lock, store.open() as connection:
            row = connection.execute("SELECT value FROM settings WHERE key='assistant_history'").fetchone()
            history = unpack(row["value"], []) if row else []
            connection.execute("INSERT OR REPLACE INTO settings VALUES('assistant_history',?)", (dumps((history + [output])[-100:]),))
        return output

    @app.get("/api/defense")
    def defense_package():
        snapshot = state()["snapshot"]
        if "roadmap" not in snapshot:
            raise problem("Run an audit to prepare a defense package.", 409)
        return defense(snapshot)

    @app.get("/api/reports/discussion")
    def discussion_draft():
        snapshot = state()["snapshot"]
        if "statistics" not in snapshot:
            raise problem("Run an audit to prepare the discussion draft.", 409)
        return discussion(snapshot)

    @app.get("/api/reports")
    def list_reports():
        with store.open() as connection:
            return [dict(row) for row in connection.execute("SELECT id,name,created,basis FROM exports ORDER BY rowid DESC LIMIT 50")]

    @app.post("/api/reports/generate", status_code=201)
    def generate_report(request: ReportRequest):
        with store.open() as connection:
            latest = store.latest(connection)
            basis = jobs.basis(store.files(connection, active=True), store.decisions(connection))
            decisions = store.decisions(connection)
        if not latest or not latest["snapshot"].get("statistics"):
            raise problem("Run an audit before generating a report.", 409)
        if latest["input_hash"] != basis:
            raise problem("The audit is stale. Complete a current audit before generating a report.", 409)
        if request.final:
            snapshot = latest["snapshot"]
            if snapshot["statistics"]["status"] != "Approved" or (
                request.kind == "defense" and not snapshot["roadmap"]["defense_ready"]
            ):
                raise problem("Resolve the applicable scientific and readiness gates before exporting a final report.", 409)
        try:
            stem, payload = render(store, request, latest, decisions)
        except ValueError as exc:
            raise problem(str(exc), 409) from exc
        report = uid()
        name = stem + "." + request.format
        with store.lock, store.open() as connection:
            current = store.latest(connection)
            current_basis = jobs.basis(store.files(connection, active=True), store.decisions(connection))
            if not current or current["id"] != latest["id"] or current_basis != basis:
                raise problem("The audit changed during export. Generate the report again.", 409)
            sha = store.put(payload)
            connection.execute("INSERT INTO exports VALUES(?,?,?,?,?,?)",
                               (report, name, sha, MEDIA[request.format], now(), latest["id"]))
            store.event(connection, "Generated report", name)
        return {"id": report, "name": name, "download": f"/api/reports/{report}/download"}

    @app.get("/api/reports/{report_id}/download")
    def download_report(report_id: str):
        with store.open() as connection:
            result = found(connection.execute("SELECT * FROM exports WHERE id=?", (report_id,)).fetchone())
        return FileResponse(store.blob(result["sha"]), filename=result["name"], media_type=result["media_type"])

    @app.get("/api/workspace/backup")
    def export_workspace():
        return Response(backup(store), media_type="application/zip",
                        headers={"Content-Disposition": 'attachment; filename="KIESIS-workspace.zip"'})

    @app.post("/api/workspace/restore")
    async def restore_workspace(archive: UploadFile = File(...), confirm: bool = Form(False)):
        if not confirm:
            raise problem("Confirm replacement of the local workspace.", 409)
        data = await archive.read(MAX_BACKUP + 1)
        if len(data) > MAX_BACKUP:
            raise problem("Import a backup smaller than 192 MB.", 413)
        try:
            recovery = await asyncio.to_thread(restore, store, data)
        except ValueError as exc:
            raise problem(str(exc), 409) from exc
        with store.lock, store.open() as connection:
            job = jobs.queue(connection) if jobs.select_dataset_for_legacy_workspace(connection) else None
        if job:
            jobs.submit(job)
        return {"restored": True, "recovery": recovery}

    @app.get("/api/health")
    def health():
        return {"ready": True}

    dist = ROOT / "dist"
    if (dist / "assets").is_dir():
        add_type("text/javascript", ".mjs")
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/")
    def home():
        response = (FileResponse(dist / "index.html") if (dist / "index.html").is_file()
                    else HTMLResponse("<h1>KIESIS</h1><p>Build the frontend before opening the workspace.</p>"))
        response.set_cookie("kiesis", session, httponly=True, samesite="strict")
        return response

    return app
