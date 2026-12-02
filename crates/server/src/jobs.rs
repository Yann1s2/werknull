use crate::Result;
use fs2::FileExt;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::{self, File, OpenOptions},
    path::{Path, PathBuf},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use werknull_core::{Arm, Model, Trainer};

pub const MAX_JOBS: usize = 24;
pub const MAX_UPDATES: u32 = 120;
const WALL_LIMIT_MS: u64 = 15 * 60 * 1000;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub id: String,
    pub seed: u32,
    pub arm: String,
    pub updates: u32,
    pub approach: String,
    pub pace: String,
    pub start: String,
}
impl Config {
    pub fn validate(&self) -> bool {
        valid_id(&self.id)
            && (1..=MAX_UPDATES).contains(&self.updates)
            && matches!(self.arm.as_str(), "A" | "B")
            && matches!(self.approach.as_str(), "ppo" | "bc-ppo" | "bc")
            && matches!(self.pace.as_str(), "fast" | "watch")
            && (matches!(self.start.as_str(), "initial" | "late")
                || self.start.strip_prefix("job-").is_some_and(valid_id))
    }
}
pub fn valid_id(id: &str) -> bool {
    (6..=56).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
pub fn read<T: DeserializeOwned>(path: &Path) -> Result<T> {
    Ok(serde_json::from_slice(&fs::read(path)?)?)
}
pub fn write(path: &Path, data: &impl Serialize) -> Result<()> {
    let tmp = path.with_extension(format!("{}.tmp", std::process::id()));
    fs::write(&tmp, serde_json::to_vec(data)?)?;
    fs::rename(tmp, path)?;
    Ok(())
}
pub fn dirs(root: &Path) -> Result<Vec<PathBuf>> {
    let mut result: Vec<_> = fs::read_dir(root)?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir() && p.join("config.json").is_file())
        .collect();
    result.sort_by_key(|p| {
        fs::metadata(p.join("config.json"))
            .and_then(|m| m.modified())
            .ok()
    });
    Ok(result)
}
pub fn summary(dir: &Path) -> Result<Value> {
    let config: Config = read(&dir.join("config.json"))?;
    let mut status: Value = match fs::read(dir.join("status.json")) {
        Ok(bytes) => serde_json::from_slice(&bytes)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound && dir.join("config.json").is_file() => {
            json!({"state":"wartend","iteration":0})
        }
        Err(e) => return Err(e.into()),
    };
    if dir.join("stop").exists() && matches!(status["state"].as_str(), Some("läuft" | "wartend")) {
        status["state"] = json!("stoppt");
    }
    status["config"] = json!(config);
    Ok(status)
}
/// A completed directory can be moved to an archive between enumeration and reading.
pub fn summaries(root: &Path) -> Result<Vec<(PathBuf, Value)>> {
    let mut result = Vec::new();
    for dir in dirs(root)? {
        match summary(&dir) {
            Ok(state) => result.push((dir, state)),
            Err(_) if !dir.join("config.json").is_file() => continue,
            Err(e) => return Err(e),
        }
    }
    Ok(result)
}
pub fn start(root: &Path, cfg: &Config, web: &Path) -> Result<(u16, Value)> {
    if !cfg.validate() {
        return Ok((
            422,
            json!({"error":"Konfiguration ausserhalb der erlaubten Grenzen."}),
        ));
    }
    let dir = root.join(&cfg.id);
    if dir.join("config.json").exists() {
        return if read::<Config>(&dir.join("config.json"))? == *cfg {
            Ok((200, summary(&dir)?))
        } else {
            Ok((
                409,
                json!({"error":"Vorgangs-ID gehört zu einer anderen Konfiguration."}),
            ))
        };
    }
    if dirs(root)?.len() >= MAX_JOBS {
        return Ok((
            429,
            json!({"error":"24 Versuche gespeichert. Vor weiteren Jobs abgeschlossene Versuche lokal archivieren."}),
        ));
    }
    let initial = match cfg.start.as_str() {
        "initial" => None,
        "late" => Some(web.join("data/late.json")),
        source => {
            let p = root.join(&source[4..]);
            if !p.join("config.json").exists()
                || !matches!(summary(&p)?["state"].as_str(), Some("fertig" | "gestoppt"))
            {
                return Ok((
                    409,
                    json!({"error":"Der Ausgangslauf braucht einen gesicherten Endstand."}),
                ));
            }
            Some(p.join("model.json"))
        }
    };
    // Only config.json makes a directory visible to the worker.
    fs::create_dir_all(&dir)?;
    if let Some(p) = initial {
        let model: Model = read(&p)?;
        write(&dir.join("initial.json"), &model)?;
    }
    write(&dir.join("config.json"), cfg)?;
    Ok((201, summary(&dir)?))
}
pub(crate) fn lock(path: &Path) -> Result<File> {
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(path)?;
    file.try_lock_exclusive()
        .map_err(|_| "Ein Prozess hält die Laborsperre.")?;
    Ok(file)
}
#[derive(Serialize, Deserialize)]
struct Resume {
    iteration: u32,
    started: u64,
    trainer: Trainer,
    history: Vec<Value>,
}

pub enum Publication<'a> {
    Frame(&'a Value),
    Checkpoint,
}
pub fn run(
    dir: &Path,
    cfg: &Config,
    root: &Path,
    mut publish: impl FnMut(Publication) -> Result<()>,
) -> Result<()> {
    let arm = if cfg.arm == "A" { Arm::A } else { Arm::B };
    let ckpt = dir.join("resume.json");
    let mut run: Resume = if ckpt.exists() {
        read(&ckpt)?
    } else {
        let trainer = if dir.join("initial.json").exists() {
            Trainer::from_model(cfg.seed as u64, arm, read(&dir.join("initial.json"))?)
        } else {
            Trainer::new(cfg.seed as u64, arm)
        };
        Resume {
            iteration: 0,
            started: if dir.join("started.json").exists() {
                read(&dir.join("started.json"))?
            } else {
                now()
            },
            trainer,
            history: vec![],
        }
    };
    let attempts_path = dir.join("attempts.json");
    let attempts = if attempts_path.exists() {
        read::<u32>(&attempts_path)?
    } else {
        0
    };
    if attempts >= 4 {
        return Err(
            "Drei Wiederanläufe ausgeschöpft. Letzter vollständiger Checkpoint bleibt erhalten."
                .into(),
        );
    }
    if !ckpt.exists() {
        write(&ckpt, &run)?;
    }
    write(&attempts_path, &(attempts + 1))?;
    write(
        &dir.join("status.json"),
        &json!({"state":"läuft","iteration":run.iteration,"updated":now(),"started":run.started,"worker_pid":std::process::id()}),
    )?;
    publish(Publication::Checkpoint)?;
    let mut last = Instant::now().checked_sub(Duration::from_secs(1)).unwrap();
    while run.iteration < cfg.updates
        && !dir.join("stop").exists()
        && now().saturating_sub(run.started) < WALL_LIMIT_MS
    {
        let bc = cfg.approach == "bc"
            || cfg.approach == "bc-ppo" && run.iteration < (cfg.updates / 3).clamp(1, 24);
        let mut live_error = None;
        let watch = cfg.pace == "watch";
        let mut observe = |frame: &werknull_core::Frame,
                           target: [f64; 2],
                           seed: u64,
                           task: werknull_core::Task| {
            if watch && frame.tick.is_multiple_of(5) && !dir.join("stop").exists() {
                thread::sleep(Duration::from_millis(35));
            }
            if live_error.is_none() && last.elapsed() >= Duration::from_millis(95) {
                last = Instant::now();
                let snap = json!({"frame":frame,"target_m":target,"world_seed":seed,"task":task,"arm":cfg.arm,"iteration":run.iteration,"updated":now(),"source":"live"});
                if let Err(e) = write(&dir.join("live.json"), &snap)
                    .and_then(|_| publish(Publication::Frame(&snap)))
                {
                    live_error = Some(e);
                }
            }
        };
        let u = if bc {
            run.trainer.demonstrate_observed(&mut observe)
        } else {
            run.trainer.update_observed(&mut observe)
        };
        if let Some(err) = live_error {
            return Err(err);
        }
        if !u.loss.is_finite() || !u.grad_norm.is_finite() {
            return Err("Nichtendlicher Gradient oder Verlust".into());
        }
        run.iteration += 1;
        run.history.push(json!({"iteration":run.iteration,"env_steps":u.env_steps,"optimizer_steps":u.optimizer_steps,"loss":u.loss,"grad_norm":u.grad_norm,"method":if bc{"BC"}else{"PPO"}}));
        let replay = json!({"frames":u.frames,"target_m":u.target_m,"seed":u.world_seed,"task":u.task,"arm":cfg.arm,"iteration":run.iteration});
        write(&dir.join("rollout.json"), &replay)?;
        write(&ckpt, &run)?;
        write(&dir.join("model.json"), &run.trainer.model())?;
        write(&dir.join("history.json"), &run.history)?;
        write(
            &dir.join("status.json"),
            &json!({"state":"läuft","iteration":run.iteration,"updated":now(),"started":run.started,"worker_pid":std::process::id(),"metrics":run.history.last()}),
        )?;
        publish(Publication::Checkpoint)?;
        write(
            &root.join("worker.json"),
            &json!({"updated":now(),"pid":std::process::id()}),
        )?;
    }
    let model = run.trainer.model();
    write(&ckpt, &run)?;
    write(&dir.join("model.json"), &model)?;
    write(&dir.join("history.json"), &run.history)?;
    let hash = format!("{:x}", Sha256::digest(fs::read(dir.join("model.json"))?));
    let state = if run.iteration == cfg.updates {
        "fertig"
    } else {
        "gestoppt"
    };
    write(
        &dir.join("status.json"),
        &json!({"state":state,"iteration":run.iteration,"updated":now(),"started":run.started,"worker_pid":std::process::id(),"metrics":run.history.last(),"model_sha256":hash,"weight_hash":model.hash(),"resume_attempts":attempts,"wall_limit":now().saturating_sub(run.started)>=WALL_LIMIT_MS}),
    )?;
    publish(Publication::Checkpoint)?;
    Ok(())
}
pub fn work(root: &Path) -> Result<()> {
    let _lease = lock(&root.join("worker.lock"))?;
    let once = env::var_os("WERKNULL_ONCE").is_some();
    loop {
        write(
            &root.join("worker.json"),
            &json!({"updated":now(),"pid":std::process::id()}),
        )?;
        for (dir, current) in summaries(root)? {
            if matches!(
                current["state"].as_str(),
                Some("wartend" | "läuft" | "stoppt")
            ) {
                let cfg: Config = serde_json::from_value(current["config"].clone())?;
                if let Err(e) = run(&dir, &cfg, root, |_| Ok(())) {
                    write(
                        &dir.join("status.json"),
                        &json!({"state":"fehlgeschlagen","error":e.to_string(),"updated":now()}),
                    )?;
                }
                if once {
                    return Ok(());
                }
            }
        }
        thread::sleep(Duration::from_millis(200));
    }
}
pub fn server_lease(root: &Path) -> Result<File> {
    lock(&root.join("server.lock"))
}
