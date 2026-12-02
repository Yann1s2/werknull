#!/usr/bin/env python3
"""End-to-end checks against two real native processes using an isolated temporary volume."""

import concurrent.futures
import hashlib
import json
import os
import pathlib
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
BIN = ROOT / "target/release/werknull-server"
PORT = int(os.getenv("WERKNULL_TEST_PORT", "8143"))
BASE = f"http://127.0.0.1:{PORT}"
REPORT = []


def request(path, content=None, code=200):
    payload = json.dumps(content).encode() if content is not None else None
    req = urllib.request.Request(
        BASE + path, data=payload, headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=4) as response:
            assert response.status == code, (response.status, code)
            return json.load(response)
    except urllib.error.HTTPError as err:
        assert err.code == code, (err.code, code, err.read())
        return json.load(err)


def wait(predicate, timeout=25):
    limit = time.monotonic() + timeout
    while time.monotonic() < limit:
        value = predicate()
        if value:
            return value
        time.sleep(0.05)
    raise RuntimeError("Zeitlimit bei Dienstprüfung")


def terminal(id):
    s = request("/api/jobs/" + id)
    return s if s["state"] in ("fertig", "gestoppt", "fehlgeschlagen") else None


def record(name, **facts):
    REPORT.append({"check": name, **facts})
    print(name, flush=True)


def stop(p):
    if p and p.poll() is None:
        p.terminate()
        p.wait(timeout=4)


with tempfile.TemporaryDirectory(prefix="werknull-jobtest-") as temp:
    env = {
        **os.environ,
        "WERKNULL_PORT": str(PORT),
        "WERKNULL_STORE": temp,
        "WERKNULL_WEB": str(ROOT / "web"),
    }

    def spawn(cmd):
        return subprocess.Popen(
            [BIN, cmd],
            cwd=ROOT,
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    def ready():
        try:
            return request("/health")["service"] == "werknull"
        except OSError:
            return False

    server = spawn("serve")
    worker = None
    try:
        wait(ready)
        base = dict(
            id="verify-persist",
            arm="A",
            seed=73,
            updates=7,
            approach="bc-ppo",
            pace="watch",
            start="initial",
        )
        assert request("/api/jobs", base, 201)["state"] == "wartend"
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(lambda _: request("/api/jobs", base), range(12)))
        assert len(request("/api/jobs")) == 1
        assert request("/api/jobs", {**base, "seed": 72}, 409)
        assert request("/api/jobs", {**base, "id": "verify-limit", "updates": 121}, 422)
        record("Warteschlange, konkurrierende Wiederholung, Konflikt und Schrittlimit")
        worker = spawn("worker")
        wait(lambda: request("/api/jobs/" + base["id"])["iteration"] >= 2)
        worker.kill()
        worker.wait()
        checkpoint_before = json.load(
            (pathlib.Path(temp) / base["id"] / "resume.json").open()
        )
        stop(server)
        server = spawn("serve")
        wait(ready)
        assert request("/api/jobs/" + base["id"])["state"] == "läuft"
        worker = spawn("worker")
        final = wait(lambda: terminal(base["id"]))
        assert final["state"] == "fertig" and final["iteration"] == 7
        assert final["resume_attempts"] == 1
        twin = {**base, "id": "verify-uninterrupted", "pace": "fast"}
        request("/api/jobs", twin, 201)
        reference = wait(lambda: terminal(twin["id"]))
        assert final["model_sha256"] == reference["model_sha256"]
        for key in ("model", "history"):
            assert request("/api/jobs/" + base["id"] + "/" + key) == request(
                "/api/jobs/" + twin["id"] + "/" + key
            )
        record(
            "Worker-SIGKILL, Serverneustart, vollständiger Resume",
            saved_iteration=checkpoint_before["iteration"],
            weight_hash=final["weight_hash"],
        )
        medium = {
            **base,
            "id": "verify-stop",
            "updates": 40,
            "arm": "B",
            "start": "job-" + base["id"],
        }
        request("/api/jobs", medium, 201)
        wait(lambda: request("/api/jobs/" + medium["id"])["iteration"] >= 1)
        s = request("/api/jobs/" + medium["id"] + "/stop", {})
        assert s["state"] in ["stoppt", "gestoppt"]
        aborted = wait(lambda: terminal(medium["id"]))
        assert aborted["state"] == "gestoppt" and 0 < aborted["iteration"] < 40
        assert request("/api/jobs/" + medium["id"] + "/model")["weights"]
        assert (
            request("/api/jobs/" + base["id"])["model_sha256"] == final["model_sha256"]
        )
        hist = request("/api/jobs/" + medium["id"] + "/history")
        assert all(0 < x["grad_norm"] < 1e12 for x in hist)
        record(
            "Anpassung einer Kopie, kontrollierter Abbruch und lesbare Gewichte",
            saved_iterations=aborted["iteration"],
        )
        stop(worker)
        worker = None
        queued = {**base, "id": "verify-queued-stop"}
        request("/api/jobs", queued, 201)
        request("/api/jobs/" + queued["id"] + "/stop", {})
        worker = spawn("worker")
        assert wait(lambda: terminal(queued["id"]))["iteration"] == 0
        # Exercise a real read error on task-owned data, preserving all other jobs.
        bad = {**base, "id": "verify-io-error", "start": "late"}
        stop(worker)
        worker = None
        request("/api/jobs", bad, 201)
        (pathlib.Path(temp) / bad["id"] / "initial.json").write_text("unvollständig")
        worker = spawn("worker")
        failed = wait(lambda: terminal(bad["id"]))
        assert failed["state"] == "fehlgeschlagen" and failed["error"]
        record("Abbruch vor dem Start und tatsächlicher Fehlerzustand")
        # Move a terminal directory atomically while the server and worker enumerate jobs.
        with tempfile.TemporaryDirectory(dir=pathlib.Path(temp).parent) as archive:
            live_path = pathlib.Path(temp) / twin["id"]
            archived = pathlib.Path(archive) / twin["id"]

            def move_and_restore():
                for _ in range(1200):
                    live_path.rename(archived)
                    time.sleep(0.0005)
                    archived.rename(live_path)

            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                moving = pool.submit(move_and_restore)
                lists = 0
                while not moving.done():
                    states = request("/api/jobs")
                    assert all("config" in state for state in states)
                    lists += 1
                moving.result()
            assert worker.poll() is None and lists > 0
            assert (
                request("/api/jobs/" + twin["id"])["model_sha256"]
                == reference["model_sha256"]
            )
            record(
                "Archivieren beim Lesen und Wiederherstellen",
                moves=1200,
                concurrent_lists=lists,
            )
        # Reproducible bounded storage: 24 dedicated IDs; replay requests do not grow a job.
        stop(worker)
        worker = None
        for i in range(24 - len(request("/api/jobs"))):
            request("/api/jobs", {**base, "id": f"verify-reserve-{i}"}, 201)
        assert request("/api/jobs", {**base, "id": "verify-overflow"}, 429)
        assert request("/api/jobs", base)["config"] == base
        record("Speichergrenze 24 und Duplikaterkennung bei vollem Archiv")
    finally:
        stop(worker)
        stop(server)
if os.getenv("WERKNULL_QA_REPORT"):
    pathlib.Path(os.environ["WERKNULL_QA_REPORT"]).write_text(
        json.dumps(REPORT, indent=2)
    )
