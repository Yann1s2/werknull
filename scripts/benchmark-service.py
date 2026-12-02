#!/usr/bin/env python3
"""Measure a complete persisted training job and real viewers on an isolated store."""

import argparse, json, os, pathlib, statistics, subprocess, tempfile, threading, time, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
BIN = ROOT / "target/release/werknull-server"
parser = argparse.ArgumentParser()
parser.add_argument("output", type=pathlib.Path)
parser.add_argument("--port", type=int, default=8156)
args = parser.parse_args()
base = f"http://127.0.0.1:{args.port}"


def request(path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(
        base + path, data=data, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=5) as r:
        raw = r.read()
        return json.loads(raw), len(raw)


def get(path):
    return request(path)[0]


def start(role, env):
    return subprocess.Popen(
        [BIN, role],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def quit(p):
    if p.poll() is None:
        p.terminate()
        p.wait(timeout=5)


def rss(pids):
    lines = subprocess.check_output(
        ["ps", "-o", "rss=", "-p", ",".join(map(str, pids))], text=True
    ).splitlines()
    return [int(s) * 1024 for s in lines if s.strip()]


def pct(values, p):
    vals = sorted(values)
    return vals[min(len(vals) - 1, int((len(vals) - 1) * p))] if vals else None


def watch(id, done, records, interval):
    while not done.is_set():
        try:
            t = time.perf_counter()
            state, status_bytes = request("/api/jobs/" + id)
            if state["state"] == "läuft":
                live, bytes_ = request("/api/jobs/" + id + "/live")
                records.append(
                    {
                        "age_ms": live.get(
                            "age_ms", max(0, time.time() * 1000 - live["updated"])
                        ),
                        "roundtrip_ms": (time.perf_counter() - t) * 1000,
                        "body_bytes": bytes_ + status_bytes,
                        "world_seed": live["world_seed"],
                        "tick": live["frame"]["tick"],
                    }
                )
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
        done.wait(interval)


def condition(id, seed, pace, n, store, worker, server):
    rounds = 120 if pace == "fast" else 8
    cfg = dict(
        id=id,
        seed=seed,
        arm="A",
        updates=rounds,
        start="initial",
        approach="ppo",
        pace=pace,
    )
    samples = [[] for _ in range(n)]
    done = threading.Event()
    start_t = time.perf_counter()
    request("/api/jobs", cfg)
    threads = [
        threading.Thread(target=watch, args=(id, done, b, 0.11 if i == 0 else 0.45))
        for i, b in enumerate(samples)
    ]
    for t in threads:
        t.start()
    peak = [0, 0]
    try:
        while True:
            state = get("/api/jobs/" + id)
            for i, size in enumerate(rss([server.pid, worker.pid])):
                peak[i] = max(peak[i], size)
            if state["state"] == "fertig":
                break
            if state["state"] == "fehlgeschlagen" or time.perf_counter() - start_t > 45:
                raise RuntimeError(state)
            time.sleep(0.02)
    finally:
        done.set()
        for t in threads:
            t.join()
    end = time.perf_counter()
    elapsed = (state["updated"] - state["started"]) / 1000
    steps = state["metrics"]["env_steps"]
    return dict(
        seed=seed,
        pace=pace,
        observers=n,
        iterations=rounds,
        active_s=elapsed,
        request_to_terminal_s=end - start_t,
        env_steps=steps,
        persisted_env_steps_per_s=steps / elapsed,
        optimizer_steps=state["metrics"]["optimizer_steps"],
        hash=state["weight_hash"],
        max_sampled_server_rss_bytes=peak[0],
        max_sampled_worker_rss_bytes=peak[1],
        job_bytes=sum(p.stat().st_size for p in (store / id).iterdir() if p.is_file()),
        viewers=[
            dict(
                samples=len(s),
                poll_interval_ms=110 if i == 0 else 450,
                body_bytes=sum(a["body_bytes"] for a in s),
                age_ms_p50=pct([a["age_ms"] for a in s], 0.5),
                age_ms_p95=pct([a["age_ms"] for a in s], 0.95),
                roundtrip_ms_p95=pct([a["roundtrip_ms"] for a in s], 0.95),
            )
            for i, s in enumerate(samples)
        ],
    )


rows = []
with tempfile.TemporaryDirectory(prefix="werknull-throughput-") as d:
    root = pathlib.Path(d)
    env = {**os.environ, "WERKNULL_PORT": str(args.port), "WERKNULL_STORE": str(root)}
    server = start("serve", env)
    worker = start("worker", env)
    try:
        for _ in range(100):
            try:
                if get("/api/lab")["worker_online"]:
                    break
            except OSError:
                pass
            time.sleep(0.05)
        # Rotate the condition order across independently seeded matched blocks.
        for offset, seed in enumerate([601, 602, 603]):
            for pace in ["fast", "watch"]:
                matches = []
                for j in range(3):
                    n = (j + offset) % 3
                    entry = condition(
                        f"bench-{seed}-{pace}-{n}", seed, pace, n, root, worker, server
                    )
                    rows.append(entry)
                    matches.append(entry["hash"])
                assert len(set(matches)) == 1
    finally:
        quit(worker)
        quit(server)
summary = []
for pace in ["fast", "watch"]:
    for n in range(3):
        vals = [
            x["persisted_env_steps_per_s"]
            for x in rows
            if x["pace"] == pace and x["observers"] == n
        ]
        summary.append(
            dict(
                pace=pace,
                observers=n,
                n=3,
                median_env_steps_per_s=statistics.median(vals),
            )
        )
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(
    json.dumps(
        {
            "schema": "werknull.service-benchmark.v1",
            "conditions": "Native M2, Rust release, one worker, persistent per-round state, concurrent project workload. Samples via HTTP; included pair of polls excludes HTTP headers. RSS sampled via ps, not a kernel high-water mark.",
            "rows": rows,
            "summary": summary,
        },
        indent=2,
    )
    + "\n"
)
print(json.dumps(summary, indent=2))
