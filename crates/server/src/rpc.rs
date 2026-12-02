//! Optional private TCP link for a worker with its own filesystem.
//! The controller owns durable state. A short renewable lease fences late writes.
use crate::{jobs, Result};
use jobs::{Config, Publication};
use serde_json::{json, Value};
use std::{
    env,
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    net::{TcpStream, ToSocketAddrs},
    path::{Path, PathBuf},
    thread,
    time::{Duration, Instant},
};
use tiny_http::{Header, Method, Request, Response, Server};

const MAX_PACKET: usize = 2 * 1024 * 1024;
const LEASE_TIME: Duration = Duration::from_secs(8);
const ARTIFACTS: [&str; 5] = ["model", "rollout", "history", "resume", "status"];
fn secret() -> Result<String> {
    let mut bytes = [0u8; 32];
    File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
fn token_path() -> Result<PathBuf> {
    env::var_os("WERKNULL_TOKEN_FILE")
        .map(PathBuf::from)
        .ok_or_else(|| "WERKNULL_TOKEN_FILE fehlt.".into())
}
fn controller_token() -> Result<String> {
    use std::os::unix::fs::OpenOptionsExt;
    let path = token_path()?;
    if !path.is_file() {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?
        }
        let value = secret()?;
        let tmp = path.with_extension("creating");
        let mut f = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .mode(0o600)
            .open(&tmp)?;
        f.write_all(value.as_bytes())?;
        f.sync_all()?;
        fs::rename(tmp, &path)?;
    }
    let key = fs::read_to_string(path)?;
    if key.trim().len() != 64 {
        return Err("Ungültiger interner Serverschlüssel.".into());
    }
    Ok(key.trim().to_owned())
}
struct Lease {
    id: String,
    worker: String,
    ticket: String,
    last: Instant,
}
struct Control {
    root: PathBuf,
    key: String,
    lease: Option<Lease>,
}
impl Control {
    fn dispatch(&mut self, mut req: Request) {
        let response = (|| -> Result<(u16, Value)> {
            let field = |name: &str| {
                req.headers()
                    .iter()
                    .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
                    .map(|h| h.value.as_str())
            };
            if req.method() != &Method::Post
                || req.url() != "/worker"
                || field("Origin").is_some()
                || field("X-Werknull-Key") != Some(self.key.as_str())
            {
                return Ok((403, json!({"error":"Privater Workerkanal."})));
            }
            let mut body = Vec::new();
            req.as_reader()
                .take(MAX_PACKET as u64 + 1)
                .read_to_end(&mut body)?;
            if body.len() > MAX_PACKET {
                return Ok((413, json!({"error":"Paket zu gross."})));
            }
            let message: Value = serde_json::from_slice(&body)?;
            self.handle(&message)
        })()
        .unwrap_or_else(|e| (500, json!({"error":e.to_string()})));
        let reply = Response::from_data(serde_json::to_vec(&response.1).unwrap())
            .with_status_code(response.0)
            .with_chunked_threshold(MAX_PACKET + 1)
            .with_header(Header::from_bytes("Content-Type", "application/json").unwrap());
        let _ = req.respond(reply);
    }
    fn handle(&mut self, m: &Value) -> Result<(u16, Value)> {
        if self
            .lease
            .as_ref()
            .is_some_and(|l| l.last.elapsed() > LEASE_TIME)
        {
            self.lease = None
        }
        let who = m["worker"].as_str().unwrap_or("");
        if who.len() != 64 || !who.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Ok((422, json!({"error":"Ungültige Worker-ID"})));
        }
        let op = m["op"].as_str().unwrap_or("");
        if op == "claim" {
            if self.lease.is_some() {
                return Ok((200, json!({"wait":true})));
            }
            jobs::write(
                &self.root.join("worker.json"),
                &json!({"updated":jobs::now(),"transport":"tcp"}),
            )?;
            for dir in jobs::dirs(&self.root)? {
                let summary = jobs::summary(&dir)?;
                if !matches!(
                    summary["state"].as_str(),
                    Some("wartend" | "läuft" | "stoppt")
                ) {
                    continue;
                }
                let config: Config = jobs::read(&dir.join("config.json"))?;
                let attempts_path = dir.join("attempts.json");
                let attempts = if attempts_path.exists() {
                    jobs::read::<u32>(&attempts_path)?
                } else {
                    0
                };
                if attempts >= 4 {
                    jobs::write(
                        &dir.join("status.json"),
                        &json!({"state":"fehlgeschlagen","error":"Wiederanlauflimit erreicht.","updated":jobs::now()}),
                    )?;
                    continue;
                }
                let started_path = dir.join("started.json");
                let started = if started_path.exists() {
                    jobs::read(&started_path)?
                } else {
                    let t = jobs::now();
                    jobs::write(&started_path, &t)?;
                    t
                };
                let mut bundle = json!({"config":config,"lease":secret()?,"attempts":attempts,"stop":dir.join("stop").exists(),"started":started});
                for name in ["initial", "resume", "rollout", "model", "history"] {
                    let path = dir.join(format!("{name}.json"));
                    if path.is_file() {
                        bundle[name] = jobs::read(&path)?
                    }
                }
                jobs::write(&attempts_path, &(attempts + 1))?;
                self.lease = Some(Lease {
                    id: config.id,
                    worker: who.to_owned(),
                    ticket: bundle["lease"].as_str().unwrap().into(),
                    last: Instant::now(),
                });
                return Ok((200, bundle));
            }
            return Ok((200, json!({"wait":true})));
        }
        let Some(lease) = self.lease.as_mut() else {
            return Ok((409, json!({"error":"Lease abgelaufen"})));
        };
        if lease.worker != who || m["lease"].as_str() != Some(&lease.ticket) {
            return Ok((409, json!({"error":"Veralteter Workerzustand"})));
        }
        lease.last = Instant::now();
        let dir = self.root.join(&lease.id);
        jobs::write(
            &self.root.join("worker.json"),
            &json!({"updated":jobs::now(),"transport":"tcp"}),
        )?;
        match op {
            "frame" => {
                let mut frame = m["frame"].clone();
                frame["received_ms"] = json!(jobs::now());
                jobs::write(&dir.join("live.json"), &frame)?;
            }
            "checkpoint" => {
                let pack = &m["artifacts"];
                if !pack["resume"].is_object() || !pack["status"].is_object() {
                    return Ok((422, json!({"error":"Unvollständiger Checkpoint"})));
                }
                // A terminal status becomes visible only after all its referenced files.
                for name in ARTIFACTS {
                    if let Some(data) = pack.get(name) {
                        jobs::write(&dir.join(format!("{name}.json")), data)?;
                    }
                }
                if matches!(
                    pack["status"]["state"].as_str(),
                    Some("fertig" | "gestoppt")
                ) {
                    self.lease = None
                }
            }
            "failure" => {
                jobs::write(
                    &dir.join("status.json"),
                    &json!({"state":"fehlgeschlagen","updated":jobs::now(),"error":m["error"].as_str().unwrap_or("Workerfehler")}),
                )?;
                self.lease = None;
            }
            _ => return Ok((422, json!({"error":"Unbekannter Operationstyp"}))),
        }
        Ok((200, json!({"stop":dir.join("stop").exists()})))
    }
}
pub fn start_if_configured(root: &Path) -> Result<()> {
    let Ok(addr) = env::var("WERKNULL_RPC_LISTEN") else {
        return Ok(());
    };
    let lease = jobs::lock(&root.join("worker.lock"))?;
    let key = controller_token()?;
    let server = Server::http(addr)?;
    let mut state = Control {
        root: root.to_owned(),
        key,
        lease: None,
    };
    thread::Builder::new()
        .name("worker-control".into())
        .spawn(move || {
            let _lease = lease;
            for req in server.incoming_requests() {
                state.dispatch(req)
            }
        })?;
    Ok(())
}

struct Client {
    address: String,
    key: String,
    worker: String,
}
impl Client {
    fn send(&self, mut msg: Value) -> Result<Value> {
        msg["worker"] = json!(self.worker);
        let data = serde_json::to_vec(&msg)?;
        if data.len() > MAX_PACKET {
            return Err("Workerpaket überschreitet das Limit".into());
        }
        let addr = self
            .address
            .to_socket_addrs()?
            .next()
            .ok_or("Workeradresse fehlt")?;
        let mut sock = TcpStream::connect_timeout(&addr, Duration::from_secs(3))?;
        sock.set_read_timeout(Some(Duration::from_secs(4)))?;
        sock.set_write_timeout(Some(Duration::from_secs(4)))?;
        write!(sock,"POST /worker HTTP/1.0\r\nHost: {}\r\nX-Werknull-Key: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",self.address,self.key,data.len())?;
        sock.write_all(&data)?;
        let mut response = Vec::new();
        sock.take((MAX_PACKET + 4096) as u64)
            .read_to_end(&mut response)?;
        let split = response
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .ok_or("Unvollständige Workerantwort")?;
        if !response.starts_with(b"HTTP/1.0 200 ") && !response.starts_with(b"HTTP/1.1 200 ") {
            return Err("Workerkanal hat die Operation nicht bestätigt.".into());
        }
        Ok(serde_json::from_slice(&response[split + 4..])?)
    }
    fn execute(&self, root: &Path, bundle: Value) -> Result<()> {
        let cfg: Config = serde_json::from_value(bundle["config"].clone())?;
        if !cfg.validate() {
            return Err("Unzulässiger Auftrag".into());
        }
        let lease = bundle["lease"].as_str().ok_or("Vorgangslease fehlt")?;
        if lease.len() != 64 || !lease.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Ungültiger Vorgangslease".into());
        }
        let dir = root.join("current");
        fs::create_dir_all(&dir)?;
        // Only files in this worker-owned temporary spool can be replaced.
        for name in [
            "initial.json",
            "resume.json",
            "rollout.json",
            "model.json",
            "history.json",
            "status.json",
            "stop",
            "live.json",
        ] {
            let path = dir.join(name);
            if path.is_file() {
                fs::remove_file(path)?
            }
        }
        jobs::write(&dir.join("attempts.json"), &bundle["attempts"])?;
        jobs::write(&dir.join("started.json"), &bundle["started"])?;
        for name in ["initial", "resume", "rollout", "model", "history"] {
            if let Some(value) = bundle.get(name) {
                jobs::write(&dir.join(format!("{name}.json")), value)?
            }
        }
        if bundle["stop"] == true {
            fs::write(dir.join("stop"), b"stop")?
        }
        let mut interrupted = false;
        let result = jobs::run(&dir, &cfg, root, |event| {
            let mut packet = match event {
                Publication::Frame(frame) => json!({"op":"frame","frame":frame}),
                Publication::Checkpoint => {
                    let mut artifacts = json!({});
                    for name in ARTIFACTS {
                        let f = dir.join(format!("{name}.json"));
                        if f.is_file() {
                            artifacts[name] = jobs::read(&f)?
                        }
                    }
                    json!({"op":"checkpoint","artifacts":artifacts})
                }
            };
            packet["lease"] = json!(lease);
            let answer = self.send(packet).inspect_err(|_| interrupted = true)?;
            if answer["stop"] == true {
                fs::write(dir.join("stop"), b"stop")?
            }
            Ok(())
        });
        if let Err(e) = result {
            if !interrupted {
                let _ = self.send(json!({"op":"failure","lease":lease,"error":e.to_string()}));
            }
            return Err(e);
        }
        Ok(())
    }
}
pub fn worker(root: &Path) -> Result<()> {
    let _lock = jobs::lock(&root.join("network-worker.lock"))?;
    let path = token_path()?;
    let client = Client {
        address: env::var("WERKNULL_CONTROL_ADDR")?,
        key: fs::read_to_string(path)?.trim().into(),
        worker: secret()?,
    };
    loop {
        match client.send(json!({"op":"claim"})) {
            Ok(bundle) if bundle["wait"] == true => {
                jobs::write(&root.join("worker.json"), &json!({"updated":jobs::now()}))?;
                thread::sleep(Duration::from_millis(650));
            }
            Ok(bundle) => {
                if let Err(e) = client.execute(root, bundle) {
                    eprintln!("Worker-Runde unterbrochen: {e}");
                    thread::sleep(LEASE_TIME)
                }
            }
            Err(_) => thread::sleep(Duration::from_secs(1)),
        }
    }
}
