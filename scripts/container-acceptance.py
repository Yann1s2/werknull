#!/usr/bin/env python3
"""Provision an isolated Compose project, kill its worker, and compare a resumed job."""

import json, os, pathlib, subprocess, time, urllib.request, uuid

repo = pathlib.Path(__file__).resolve().parents[1]
env = {**os.environ, "WERKNULL_HOST_PORT": os.getenv("WERKNULL_TEST_PORT", "8145")}
port = env["WERKNULL_HOST_PORT"]
project = "werknull-proof-" + uuid.uuid4().hex[:10]
env["WERKNULL_IMAGE"] = project + ":tested"


def compose(*args):
    result = subprocess.run(
        ["docker", "compose", "-p", project, *args],
        cwd=repo,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    if result.returncode:
        raise RuntimeError(result.stderr or result.stdout)
    return result.stdout.strip()


def api(path, body=None):
    r = urllib.request.Request(
        "http://127.0.0.1:" + port + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(r, timeout=5) as res:
        return json.load(res)


def wait(fn, timeout=60):
    stop = time.monotonic() + timeout
    while time.monotonic() < stop:
        try:
            v = fn()
            if v:
                return v
        except OSError:
            pass
        time.sleep(0.12)
    raise RuntimeError("Zeitlimit beim Compose-Test")


def done(id):
    v = api("/api/jobs/" + id)
    if v["state"] == "fehlgeschlagen":
        raise ValueError(v)
    return v if v["state"] == "fertig" else None


def inspect(service):
    ident = compose("ps", "-q", service)
    return json.loads(subprocess.check_output(["docker", "inspect", ident], env=env))[0]


try:
    compose("up", "-d", "--build")
    wait(lambda: api("/api/lab")["worker_online"])
    info = inspect("worker")
    assert (
        info["HostConfig"]["Memory"] == 192 * 1024**2
        and info["HostConfig"]["NanoCpus"] == 10**9
    )
    assert not any(m["Destination"] == "/lab/jobs" for m in info["Mounts"])
    assert "network-worker" in info["Config"]["Cmd"]
    job = dict(
        id="proof-network",
        seed=481,
        arm="B",
        approach="bc-ppo",
        start="late",
        pace="watch",
        updates=12,
    )
    api("/api/jobs", job)
    wait(lambda: api("/api/jobs/proof-network")["iteration"] >= 2)
    before = api("/api/jobs/proof-network")
    snap = api("/api/jobs/proof-network/live")
    assert len(snap["frame"]["q_rad"]) == 2
    compose("kill", "-s", "SIGKILL", "worker")
    compose("up", "-d", "worker")
    finished = wait(lambda: done(job["id"]))
    assert finished["resume_attempts"] >= 1
    twin = {**job, "id": "proof-uninterrupted", "pace": "fast"}
    api("/api/jobs", twin)
    ref = wait(lambda: done(twin["id"]))
    assert finished["weight_hash"] == ref["weight_hash"]
    assert api("/api/jobs/proof-network/history") == api(
        "/api/jobs/proof-uninterrupted/history"
    )
    outage = {**job, "id": "proof-controller"}
    api("/api/jobs", outage)
    wait(lambda: api("/api/jobs/proof-controller")["iteration"] >= 2)
    saved = api("/api/jobs/proof-controller")["iteration"]
    worker_id = compose("ps", "-q", "worker")
    compose("kill", "-s", "SIGKILL", "server")
    compose("up", "-d", "--no-deps", "server")
    after_server_loss = wait(lambda: done(outage["id"]))
    assert compose("ps", "-q", "worker") == worker_id
    assert after_server_loss["resume_attempts"] >= 1
    assert after_server_loss["weight_hash"] == ref["weight_hash"]
    assert api("/api/jobs/proof-controller/history") == api(
        "/api/jobs/proof-uninterrupted/history"
    )
    compose("down")
    compose("up", "-d", "--no-build")
    wait(lambda: api("/api/lab")["worker_online"])
    restored = api("/api/jobs/proof-network")
    assert (
        restored["state"] == "fertig"
        and restored["model_sha256"] == finished["model_sha256"]
    )
    assert len(api("/api/jobs/proof-network/rollout")["frames"]) == 151
    result = dict(
        platform=info["Platform"],
        image=info["Image"],
        worker_command=info["Config"]["Cmd"],
        worker_has_job_volume=False,
        worker_memory=info["HostConfig"]["Memory"],
        worker_cpu=1,
        kill_after=before["iteration"],
        resume_count=finished["resume_attempts"],
        iterations=finished["iteration"],
        weight_hash=finished["weight_hash"],
        matching_history=True,
        controller_kill_after=saved,
        controller_loss_resume_count=after_server_loss["resume_attempts"],
        same_worker_after_controller_outage=True,
        complete_recreate=True,
        retained_frames=151,
    )
    print(json.dumps(result, indent=2))
    if os.getenv("WERKNULL_QA_REPORT"):
        pathlib.Path(os.environ["WERKNULL_QA_REPORT"]).write_text(
            json.dumps(result, indent=2)
        )
finally:
    compose("down", "-v", "--remove-orphans")
    subprocess.run(
        ["docker", "image", "rm", env["WERKNULL_IMAGE"]],
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
