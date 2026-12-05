from test_foundation import client, wait
from backend.sources import STARTER_SOURCES


def test_workspace_backup_restore_and_corrupt_archive(tmp_path):
    with client(tmp_path) as api:
        api.get("/")
        job = api.post("/api/files/seed").json()["job"]
        assert wait(api, job)["status"] == "complete"
        old = api.get("/api/workspace/backup")
        assert old.status_code == 200
        evidence = api.post("/api/evidence/upload", data={"role": "other evidence"}, files={"uploads": ("synthetic-test.txt", b"Test note")}).json()
        assert wait(api, evidence["job"])["status"] == "complete"
        assert len(api.get("/api/files").json()) == len(STARTER_SOURCES) + 1
        rejected = api.post("/api/workspace/restore", data={"confirm": True}, files={"archive": ("corrupt.zip", b"invalid")})
        assert rejected.status_code == 409
        response = api.post("/api/workspace/restore", data={"confirm": True}, files={"archive": ("backup.zip", old.content)})
        assert response.status_code == 200, response.text
        assert (tmp_path / response.json()["recovery"]).is_file()
        assert len(api.get("/api/files").json()) == len(STARTER_SOURCES)
        assert api.get("/api/state").json()["audit"] == job
