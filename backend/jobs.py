from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
import logging
import re

from .sources import PRIMARY_DATASET, ROLES, STARTER_SOURCES, extract, identify, report_group
from .store import dumps, now, uid


log = logging.getLogger(__name__)


class Jobs:
    def __init__(self, store, analyze):
        self.store = store
        self.analyze = analyze
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="kiesis-audit")

    def register(self, connection, name, role, data):
        name = Path(name.replace("\\", "/")).name
        role = role or identify(name)
        if role not in ROLES:
            raise ValueError(f"Choose a role for {name}.")
        if not name or len(name) > 180:
            raise ValueError("Use a filename of up to 180 characters.")
        digest = sha256(data).hexdigest()
        existing = connection.execute("SELECT id FROM files WHERE sha=?", (digest,)).fetchone()
        if existing:
            return existing["id"]
        self.store.put(data)
        file_id = uid()
        if role == "manuscript":
            connection.execute("UPDATE files SET active=0 WHERE role='manuscript'")
        active = role != "dataset" or not connection.execute(
            "SELECT 1 FROM files WHERE role='dataset' AND active=1 LIMIT 1"
        ).fetchone()
        connection.execute(
            "INSERT INTO files(id,name,role,report_group,sha,size,created,active) VALUES(?,?,?,?,?,?,?,?)",
            (file_id, name, role, report_group(name, role), digest, len(data), now(), active),
        )
        self.store.event(connection, "Imported file", name)
        return file_id

    def seed(self, connection, workspace):
        missing = [name for name in STARTER_SOURCES if not (workspace / name).is_file()]
        if missing:
            raise ValueError("Missing supplied files: " + ", ".join(missing))
        return [self.register(connection, name, role, (workspace / name).read_bytes())
                for name, role in STARTER_SOURCES.items()]

    def select_dataset_for_legacy_workspace(self, connection):
        rows = connection.execute(
            "SELECT id,name FROM files WHERE role='dataset' AND active=1"
        ).fetchall()
        if len(rows) < 2:
            return False
        preferred = [row for row in rows if row["name"] == PRIMARY_DATASET]
        connection.execute("UPDATE files SET active=0 WHERE role='dataset'")
        if len(preferred) == 1:
            connection.execute("UPDATE files SET active=1 WHERE id=?", (preferred[0]["id"],))
            self.store.event(connection, "Selected dataset", PRIMARY_DATASET)
        else:
            self.store.event(connection, "Dataset selection needed", "Choose one workbook under Workspace")
        return True

    def queue(self, connection):
        job = uid()
        connection.execute("INSERT INTO jobs(id,status,stage,sequence,created,updated) VALUES(?,?,?,?,?,?)",
                           (job, "queued", "Waiting to read sources", 0, now(), now()))
        self.store.set_job(connection, job, "queued", "Waiting to read sources")
        return job

    def submit(self, job):
        self.pool.submit(self.run, job)

    def update(self, job, status, stage, error=None):
        with self.store.lock, self.store.open() as connection:
            self.store.set_job(connection, job, status, stage, error)

    def read_source(self, file):
        try:
            extraction = extract(file["name"], self.store.blob(file["sha"]).read_bytes(), file["role"])
        except Exception as exc:
            log.info("Could not extract source %s: %s", file["id"], type(exc).__name__)
            error = str(exc) if type(exc) is ValueError else "This file could not be decoded. Supply a readable copy."
            with self.store.lock, self.store.open() as connection:
                connection.execute("UPDATE files SET extraction=NULL,error=? WHERE id=?", (error, file["id"]))
            return error
        with self.store.lock, self.store.open() as connection:
            connection.execute("UPDATE files SET extraction=?,error=NULL WHERE id=?",
                               (dumps(extraction), file["id"]))
            connection.execute("DELETE FROM search WHERE file_id=?", (file["id"],))
            connection.executemany("INSERT INTO search VALUES (?,?,?,?,?)", [
                (file["id"], p["id"], file["name"], p["section"], p["text"]) for p in extraction["passages"]
            ])
            connection.executemany("INSERT INTO search VALUES (?,?,?,?,?)", [
                (file["id"], "sheet:" + sheet["name"] + "!" + cell["address"],
                 file["name"], sheet["name"], str(cell["value"]))
                for sheet in extraction["sheets"] for cell in sheet["cells"]
                if cell["value"] is not None
            ])
        return None

    @staticmethod
    def basis(files, decisions):
        inputs = [(file["sha"], file["role"], file["active"]) for file in files]
        return sha256(dumps([inputs, [entry["id"] for entry in decisions], 1]).encode()).hexdigest()

    def run(self, job):
        try:
            with self.store.lock, self.store.open() as connection:
                self.store.set_job(connection, job, "running", "Reading queued sources")
                self.select_dataset_for_legacy_workspace(connection)
                pending = [file for file in self.store.files(connection, active=True) if not file["extracted"]]
            errors = []
            for file in pending:
                self.update(job, "running", "Reading spreadsheet" if file["role"] == "dataset" else "Reading document")
                error = self.read_source(file)
                if error:
                    errors.append(f"{file['name']}: {error}")
            if errors:
                self.update(job, "failed", "Source extraction failed", " · ".join(errors))
                return
            with self.store.lock, self.store.open() as connection:
                files = self.store.files(connection, extracted=True, active=True)
                decisions = self.store.decisions(connection)
                previous = self.store.latest(connection)
            # A new upload can arrive during extraction. Its own job will handle it.
            basis = self.basis(files, decisions)
            if any(file["extraction"] is None for file in files):
                self.update(job, "superseded", "A newer upload is queued")
                return
            snapshot = self.analyze(files, decisions, lambda stage: self.update(job, "running", stage),
                                    previous["snapshot"] if previous else {})
            with self.store.lock, self.store.open() as connection:
                current = self.basis(self.store.files(connection, active=True), self.store.decisions(connection))
                if current != basis:
                    self.store.set_job(connection, job, "superseded", "New evidence changed the audit inputs")
                    return
                connection.execute("UPDATE jobs SET active=0 WHERE active=1")
                connection.execute("UPDATE jobs SET active=1,snapshot=?,input_hash=? WHERE id=?",
                                   (dumps(snapshot), basis, job))
                self.store.set_job(connection, job, "complete", "Audit complete")
                self.store.event(connection, "Completed audit", job)
        except Exception:
            log.exception("Audit failed")
            self.update(job, "failed", "Audit failed", "The audit could not finish. Retry after reviewing the sources.")

    def search(self, connection, query):
        words = re.findall(r"[\w-]+", query.casefold())[:10]
        if not words:
            return []
        match = " OR ".join(f'"{word}"' for word in words)
        return [dict(row) for row in connection.execute(
            """SELECT file_id AS file,locator,title,section,
            substr(text,1,800) || CASE WHEN length(text)>800 THEN ' …' ELSE '' END AS text
            FROM search JOIN files ON files.id=search.file_id WHERE search MATCH ? AND files.active=1
            ORDER BY rank LIMIT 12""", (match,),
        )]
