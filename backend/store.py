from contextlib import contextmanager
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path
from threading import RLock
from uuid import uuid4
import json
import sqlite3

from sqlalchemy import create_engine


MIGRATIONS = [
    [
        """CREATE TABLE files (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, report_group TEXT,
            sha TEXT NOT NULL UNIQUE, size INTEGER NOT NULL, created TEXT NOT NULL,
            extraction TEXT, error TEXT, active INTEGER NOT NULL DEFAULT 1
        )""",
        """CREATE TABLE jobs (
            id TEXT PRIMARY KEY, status TEXT NOT NULL, stage TEXT NOT NULL,
            sequence INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
            error TEXT, snapshot TEXT, input_hash TEXT, active INTEGER NOT NULL DEFAULT 0
        )""",
        """CREATE TABLE decisions (
            id TEXT PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL,
            state TEXT NOT NULL, note TEXT NOT NULL, value TEXT, evidence TEXT NOT NULL,
            basis TEXT, created TEXT NOT NULL
        )""",
        """CREATE TABLE activity (
            id INTEGER PRIMARY KEY, action TEXT NOT NULL, target TEXT NOT NULL, created TEXT NOT NULL
        )""",
        """CREATE TABLE exports (
            id TEXT PRIMARY KEY, name TEXT NOT NULL, sha TEXT NOT NULL,
            media_type TEXT NOT NULL, created TEXT NOT NULL, basis TEXT
        )""",
        """CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)""",
        """CREATE VIRTUAL TABLE search USING fts5(file_id UNINDEXED, locator UNINDEXED, title, section, text)""",
        """CREATE TABLE job_events (
            job_id TEXT NOT NULL REFERENCES jobs(id), sequence INTEGER NOT NULL, status TEXT NOT NULL,
            stage TEXT NOT NULL, created TEXT NOT NULL, error TEXT, PRIMARY KEY (job_id, sequence)
        )""",
    ]
]


def now():
    return datetime.now(UTC).isoformat(timespec="milliseconds")


def uid():
    return uuid4().hex


def dumps(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def unpack(value, fallback=None):
    return json.loads(value) if value is not None else fallback


class Store:
    def __init__(self, directory):
        self.root = Path(directory).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.objects = self.root / "objects"
        self.objects.mkdir(exist_ok=True)
        self.db = self.root / "workspace.sqlite3"
        self.lock = RLock()
        engine = create_engine("sqlite:///" + self.db.as_posix())
        try:
            with engine.begin() as connection:
                version = connection.exec_driver_sql("PRAGMA user_version").scalar()
                if version > len(MIGRATIONS):
                    raise RuntimeError("This workspace belongs to a newer KIESIS version.")
                for index, migration in enumerate(MIGRATIONS[version:], version + 1):
                    for statement in migration:
                        connection.exec_driver_sql(statement)
                    connection.exec_driver_sql(f"PRAGMA user_version = {index}")
        finally:
            engine.dispose()
        with self.open() as connection:
            connection.execute("PRAGMA journal_mode=WAL")
            for row in connection.execute("SELECT id FROM jobs WHERE status IN ('queued','running')").fetchall():
                self.set_job(connection, row["id"], "failed", "Interrupted",
                             "The application restarted. Retry this audit.")

    @contextmanager
    def open(self):
        connection = sqlite3.connect(self.db, timeout=15)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def blob(self, digest):
        if len(digest) != 64 or any(char not in "0123456789abcdef" for char in digest):
            raise ValueError("Invalid object identifier.")
        return self.objects / digest

    def put(self, content):
        digest = sha256(content).hexdigest()
        path = self.blob(digest)
        if not path.exists():
            temp = self.objects / uid()
            try:
                temp.write_bytes(content)
                temp.replace(path)
            finally:
                temp.unlink(missing_ok=True)
        return digest

    def files(self, connection, *, extracted=False, active=False):
        columns = "*" if extracted else (
            "id,name,role,report_group,sha,size,created,error,active,extraction IS NOT NULL AS extracted"
        )
        rows = [dict(row) for row in connection.execute(
            f"SELECT {columns} FROM files " + ("WHERE active=1 " if active else "") + "ORDER BY rowid"
        )]
        for row in rows:
            if extracted:
                row["extraction"] = unpack(row["extraction"])
        return rows

    def decisions(self, connection):
        data = [dict(row) for row in connection.execute("SELECT * FROM decisions ORDER BY rowid")]
        for entry in data:
            entry["value"] = unpack(entry["value"])
            entry["evidence"] = unpack(entry["evidence"], [])
        return data

    def event(self, connection, action, target):
        connection.execute("INSERT INTO activity(action,target,created) VALUES (?,?,?)", (action, target, now()))

    def latest(self, connection):
        row = connection.execute("SELECT * FROM jobs WHERE active=1").fetchone()
        return dict(row) | {"snapshot": unpack(row["snapshot"])} if row else None

    def set_job(self, connection, job, status, stage, error=None):
        connection.execute(
            "UPDATE jobs SET status=?,stage=?,error=?,sequence=sequence+1,updated=? WHERE id=?",
            (status, stage, error, now(), job),
        )
        connection.execute(
            """INSERT INTO job_events(job_id,sequence,status,stage,created,error)
            SELECT id,sequence,status,stage,updated,error FROM jobs WHERE id=?""", (job,),
        )
