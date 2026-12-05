from contextlib import closing
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile
import sqlite3

from .store import MIGRATIONS, dumps, uid, unpack


MAX_BACKUP = 192 * 1024 * 1024


def hashes(connection):
    return {row[0] for row in connection.execute("SELECT sha FROM files UNION SELECT sha FROM exports")}


def backup(store):
    buffer = BytesIO()
    temporary = store.root / (uid() + ".sqlite3")
    try:
        with store.lock, store.open() as source, closing(sqlite3.connect(temporary)) as copy:
            source.backup(copy)
            objects = sorted(hashes(copy))
            # The copied database must be standalone.
            copy.execute("PRAGMA journal_mode=DELETE")
        with ZipFile(buffer, "w", compression=ZIP_DEFLATED) as archive:
            archive.writestr("manifest.json", dumps({"format": "kiesis-backup-1", "objects": objects}))
            archive.write(temporary, "workspace.sqlite3")
            for digest in objects:
                archive.write(store.blob(digest), f"objects/{digest}")
        return buffer.getvalue()
    finally:
        temporary.unlink(missing_ok=True)


def schema(connection):
    return connection.execute(
        "SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name"
    ).fetchall()


def restore(store, data):
    temporary = store.root / (uid() + ".sqlite3")
    try:
        with ZipFile(BytesIO(data)) as archive:
            infos = archive.infolist()
            members = {item.filename for item in infos}
            if len(infos) > 5000 or len(members) != len(infos) or sum(item.file_size for item in infos) > MAX_BACKUP:
                raise ValueError("This archive exceeds the restore limit or contains duplicate entries.")
            manifest = unpack(archive.read("manifest.json").decode("utf-8"))
            if manifest.get("format") != "kiesis-backup-1" or not isinstance(manifest.get("objects"), list):
                raise ValueError("Choose a KIESIS backup archive.")
            objects = set(manifest["objects"])
            if members != {"manifest.json", "workspace.sqlite3"} | {f"objects/{digest}" for digest in objects}:
                raise ValueError("The archive does not match its manifest.")
            temporary.write_bytes(archive.read("workspace.sqlite3"))
            with store.lock, closing(sqlite3.connect(temporary)) as source, store.open() as destination:
                if tuple(tuple(row) for row in schema(destination)) != tuple(schema(source)):
                    raise ValueError("The backup schema differs from the current KIESIS release.")
                if source.execute("PRAGMA user_version").fetchone()[0] != len(MIGRATIONS):
                    raise ValueError("The backup belongs to a different schema version.")
                if source.execute("PRAGMA integrity_check").fetchone()[0] != "ok" or source.execute("PRAGMA foreign_key_check").fetchone():
                    raise ValueError("The backup database failed integrity checks.")
                if hashes(source) != objects:
                    raise ValueError("Backup file references do not match the manifest.")
                if destination.execute("SELECT 1 FROM jobs WHERE status IN ('running','queued') LIMIT 1").fetchone():
                    raise ValueError("Wait for the current audit to finish before restoring.")
                for digest in objects:
                    store.blob(digest)
                    blob = archive.read(f"objects/{digest}")
                    if sha256(blob).hexdigest() != digest:
                        raise ValueError("A source file in this backup failed checksum verification.")
                    store.put(blob)
                recovery_name = f"recovery-{uid()[:10]}.zip"
                (store.root / recovery_name).write_bytes(backup(store))
                source.backup(destination)
                for row in destination.execute("SELECT id FROM jobs WHERE status IN ('queued','running')").fetchall():
                    store.set_job(destination, row["id"], "failed", "Interrupted", "Retry this audit after restore.")
                store.event(destination, "Restored workspace", recovery_name)
                return recovery_name
    except (BadZipFile, KeyError, TypeError, sqlite3.DatabaseError, UnicodeDecodeError) as exc:
        raise ValueError("The archive is damaged or is not a supported KIESIS backup.") from exc
    finally:
        temporary.unlink(missing_ok=True)
