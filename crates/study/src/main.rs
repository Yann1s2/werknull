mod bench;
mod budget;
mod chronicle;
mod diagnostics;
mod equilibrium;
mod history;
mod interactions;
mod target_domain;
use serde_json::{json, Value};
use std::{env, fs, path::Path, time::Instant};
use werknull_core::*;
const HW: Hardware = Hardware {
    torque_nm: 8.,
    encoder_bits: 12,
    delay_ms: 0,
    payload_kg: 0.,
};
const VAL: u64 = 60_000;
const N_VAL: u64 = 16;
const TEST: u64 = 81_000;
const N_TEST: u64 = 32;
const SEEDS: [u64; 3] = [17, 29, 43];
const A_BC: usize = 700;
const A_PPO: usize = 60;
const B_BC: usize = 64;
const B_PPO: usize = 12;
const FINETUNE_RATE: f64 = 0.000012;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn save(path: impl AsRef<Path>, obj: &impl serde::Serialize) -> Result<()> {
    if let Some(dir) = path.as_ref().parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(path, serde_json::to_vec(obj)?)?;
    Ok(())
}
fn validation(m: &Model, arm: Arm) -> (usize, f64) {
    let mut wins = 0;
    let mut error = 0.;
    for seed in VAL..VAL + N_VAL {
        for t in [Task::Reach, Task::Impulse] {
            let s = score(&Controller::Network(m), arm, HW, seed, t);
            wins += usize::from(s.success);
            error += s.end_error_mm;
        }
    }
    (wins, error / (2 * N_VAL) as f64)
}
fn train(
    seed: u64,
    arm: Arm,
    model: Option<Model>,
    bc: usize,
    ppo: usize,
    data: &Path,
    tag: &str,
) -> Result<Model> {
    let mut tr = match model {
        Some(m) => Trainer::from_model(seed, arm, m),
        None => Trainer::new(seed, arm),
    };
    let initial = tr.model();
    let start = Instant::now();
    save(data.join(format!("{tag}-initial.json")), &initial)?;
    let mut history = Vec::new();
    let mut worlds = String::from("iteration,method,world_seed,task\n");
    for it in 0..(bc + ppo) {
        let up = if it < bc {
            tr.demonstrate()
        } else if bc == 0 {
            tr.update()
        } else {
            tr.ppo(FINETUNE_RATE)
        };
        for (seed, task) in &up.worlds {
            worlds.push_str(&format!("{},{},{seed},{task:?}\n", it + 1, up.method));
        }
        if it == 0
            || it + 1 == bc
            || it + 1 == bc + ppo
            || (it + 1) % 100 == 0
            || (bc == 0 && (it + 1) % 20 == 0)
        {
            let (wins, err) = validation(tr.model_ref(), arm);
            history.push(json!({"iteration":it+1,"phase":up.method,"steps":tr.env_steps,"demo_steps":tr.demo_steps,"updates":up.optimizer_steps,"gradient_l2":up.grad_norm,"loss":up.loss,"validation_successes":wins,"validation_n":2*N_VAL,"mean_end_error_mm":err,"elapsed_s":start.elapsed().as_secs_f64()}));
            println!(
                "{tag} seed {seed} iter {} val {wins}/{} error {:.2} mm",
                it + 1,
                2 * N_VAL,
                err
            );
        }
        if it + 1 == if bc > 0 { bc.min(100) } else { ppo.min(20) } {
            save(data.join(format!("{tag}-early.json")), tr.model_ref())?;
        }
        if it + 1 == bc {
            save(data.join(format!("{tag}-bc.json")), tr.model_ref())?;
        }
    }
    fs::write(data.join(format!("{tag}-worlds.csv")), worlds)?;
    save(data.join(format!("{tag}-late.json")), tr.model_ref())?;
    save(data.join(format!("{tag}-history.json")), &history)?;
    save(
        data.join(format!("{tag}-budget.json")),
        &json!({"seed":seed,"arm":arm,"bc_rollouts":bc,"ppo_rollouts_of_2_worlds":ppo,"demonstration_env_steps":tr.demo_steps,"rl_env_steps":tr.env_steps-tr.demo_steps,"local_optimizer_updates":tr.adam_step,"weights_hash":tr.model_ref().hash(),"wall_s_including_validation":start.elapsed().as_secs_f64()}),
    )?;
    if seed == SEEDS[0] {
        save(data.join(format!("{tag}-trainer.json")), &tr)?;
    }
    Ok(tr.model())
}
fn read_model(path: impl AsRef<Path>) -> Result<Model> {
    let m: Model = serde_json::from_slice(&fs::read(path)?)?;
    if !m.valid() {
        return Err("Unsupported or corrupt model".into());
    }
    Ok(m)
}
fn stage(method: &str, phase: &str) -> String {
    if method == "bc" {
        return match phase {
            "late" => "bc-ppo-bc".into(),
            "early" => "bc-ppo-early".into(),
            _ => "bc-ppo-initial".into(),
        };
    }
    format!("{method}-{phase}")
}
fn research(data: &Path) -> Result<()> {
    fs::create_dir_all(data)?;
    for seed in SEEDS {
        let dir = data.join(format!("seeds/{seed}"));
        for (method, bc, ppo) in [
            ("ppo", 0, A_PPO),
            ("ppo-matched", 0, A_PPO + A_BC / 2),
            ("bc-ppo", A_BC, A_PPO),
        ] {
            train(seed, Arm::A, None, bc, ppo, &dir, method)?;
        }
    }
    // Pre-registered selection uses validation success, then validation end error,
    // pooled equally across training seeds. Final test data plays no role.
    let mut ranking = Vec::new();
    for method in ["ppo", "ppo-matched", "bc", "bc-ppo"] {
        let mut wins = 0;
        let mut err = 0.;
        for seed in SEEDS {
            let (w, e) = validation(
                &read_model(data.join(format!("seeds/{seed}/{}.json", stage(method, "late"))))?,
                Arm::A,
            );
            wins += w;
            err += e;
        }
        ranking.push((method, wins, err / SEEDS.len() as f64));
    }
    ranking.sort_by(|x, y| y.1.cmp(&x.1).then_with(|| x.2.total_cmp(&y.2)));
    let winner = ranking[0].0;
    save(
        data.join("selection.json"),
        &json!({"validation_ranking":ranking,"winner":winner}),
    )?;
    for seed in SEEDS {
        let dir = data.join(format!("seeds/{seed}"));
        let selected = read_model(dir.join(format!("{}.json", stage(winner, "late"))))?;
        train(seed, Arm::B, Some(selected), B_BC, B_PPO, &dir, "adapted")?;
        train(seed, Arm::B, None, B_BC, B_PPO, &dir, "fresh-b")?;
    }
    report(data, winner)
}
fn fmt(v: Option<f64>) -> String {
    v.map(|v| format!("{v:.9}")).unwrap_or_default()
}
fn report(data: &Path, winner: &str) -> Result<()> {
    let mut rows=String::from("model_seed,world_seed,mode,arm,task,model_hash,optimizer_steps,success,end_error_mm,time_to_stable_s,saturation_fraction,work_j,terminal_hold_s\n");
    let mut table = Vec::new();
    let mut worst = (0., TEST, Task::Reach);
    for seed in SEEDS {
        let dir = data.join(format!("seeds/{seed}"));
        let policies = [
            ("initial", stage(winner, "initial")),
            ("early", stage(winner, "early")),
            ("ppo", "ppo-late".into()),
            ("bc", "bc-ppo-bc".into()),
            ("bc-ppo", "bc-ppo-late".into()),
            ("ppo-matched", "ppo-matched-late".into()),
            ("trained", stage(winner, "late")),
            ("zero-shot", stage(winner, "late")),
            ("adapted", "adapted-late".into()),
            ("fresh-b", "fresh-b-late".into()),
            ("analytic", "".into()),
            ("random", "".into()),
            ("analytic-b", "".into()),
            ("random-b", "".into()),
        ];
        for (mode, file) in policies {
            let arm =
                if ["zero-shot", "adapted", "fresh-b", "analytic-b", "random-b"].contains(&mode) {
                    Arm::B
                } else {
                    Arm::A
                };
            let model = if !file.is_empty() {
                Some(read_model(dir.join(format!("{file}.json")))?)
            } else {
                None
            };
            if model.is_none() && seed != SEEDS[0] {
                continue;
            }
            let label = model.as_ref().map(|m| m.hash()).unwrap_or_default();
            let nup = model.as_ref().map_or(0, |m| m.optimizer_steps);
            let policy = if let Some(ref m) = model {
                Controller::Network(m)
            } else if mode.starts_with("analytic") {
                Controller::Analytic
            } else {
                Controller::Random
            };
            for task in [Task::Reach, Task::Impulse] {
                let mut wins = 0;
                let mut error = 0.;
                let mut work = 0.;
                let mut sat = 0.;
                let mut stable = 0.;
                for world_seed in TEST..TEST + N_TEST {
                    let s = score(&policy, arm, HW, world_seed, task);
                    wins += usize::from(s.success);
                    error += s.end_error_mm;
                    work += s.work_j;
                    sat += s.saturation_fraction;
                    stable += s.time_to_stable_s.unwrap_or(0.);
                    if mode == "zero-shot" && seed == SEEDS[0] && s.end_error_mm > worst.0 {
                        worst = (s.end_error_mm, world_seed, task);
                    }
                    rows.push_str(&format!("{seed},{world_seed},{mode},{arm:?},{task:?},{label},{nup},{},{:.9},{},{:.9},{:.9},{:.9}\n",u8::from(s.success),s.end_error_mm,fmt(s.time_to_stable_s),s.saturation_fraction,s.work_j,s.terminal_hold_s));
                }
                let n = N_TEST as f64;
                table.push(json!({"model_seed":seed,"arm":arm,"mode":mode,"task":task,"successes":wins,"n":N_TEST,"mean_end_error_mm":error/n,"mean_work_j":work/n,"mean_saturation_fraction":sat/n,"mean_time_to_stable_s_successes_only":if wins>0{Some(stable/wins as f64)}else{None}}));
            }
        }
    }
    fs::write(data.join("results.csv"), rows)?;
    save(data.join("summary.json"), &table)?;
    let dir = data.join(format!("seeds/{}", SEEDS[0]));
    for (name, from) in [
        ("initial", stage(winner, "initial")),
        ("early", stage(winner, "early")),
        ("late", stage(winner, "late")),
        ("adapted", "adapted-late".into()),
        ("fresh-b", "fresh-b-late".into()),
    ] {
        fs::copy(
            dir.join(format!("{from}.json")),
            data.join(format!("{name}.json")),
        )?;
    }
    let selected = read_model(data.join("late.json"))?;
    let public_seed = TEST;
    for (arm, name) in [(Arm::A, "a"), (Arm::B, "b")] {
        save(
            data.join(format!("{name}.json")),
            &run_episode(&selected, arm, HW, public_seed, Task::Reach),
        )?;
    }
    save(
        data.join("worst-b.json"),
        &run_episode(&selected, Arm::B, HW, worst.1, worst.2),
    )?;
    let tr = trajectory(&selected, Arm::A, HW, public_seed, Task::Reach);
    let jsonl = tr
        .iter()
        .map(serde_json::to_string)
        .collect::<std::result::Result<Vec<_>, _>>()?
        .join("\n")
        + "\n";
    fs::write(data.join("trajectory.jsonl"), jsonl)?;
    let mut hw_rows =
        String::from("seed,task,arm,bits,success,end_error_mm,saturation_fraction,work_j\n");
    for seed in 90_000..90_032 {
        for bits in [12, 9] {
            let hw = Hardware {
                encoder_bits: bits,
                ..HW
            };
            let s = score(
                &Controller::Network(&selected),
                Arm::A,
                hw,
                seed,
                Task::Reach,
            );
            hw_rows.push_str(&format!(
                "{seed},Reach,A,{bits},{},{:.9},{:.9},{:.9}\n",
                u8::from(s.success),
                s.end_error_mm,
                s.saturation_fraction,
                s.work_j
            ));
        }
    }
    fs::write(data.join("hardware-pairs.csv"), hw_rows)?;
    for (name, arm, bits) in [
        ("example-a", Arm::A, 12),
        ("example-b", Arm::B, 12),
        ("example-encoder", Arm::A, 9),
    ] {
        save(
            data.join(format!("{name}.json")),
            &json!({
                "schema": SCHEMA, "weights":"late.json", "arm":arm, "hardware":Hardware{encoder_bits:bits,..HW}, "seed":public_seed,
                "task":Task::Reach,"target":null
            }),
        )?;
    }
    let mut manifest = json!({"schema":SCHEMA,"model_hash":selected.hash(),"model_seed":SEEDS[0],"model_seeds":SEEDS,"winner":winner,"optimizer_steps":selected.optimizer_steps,"demo_seed":public_seed,"world_seed":public_seed,"seeds":{"train_range_inclusive":[1000000,1000999999],"validation":(VAL..VAL+N_VAL).collect::<Vec<_>>(),"test":(TEST..TEST+N_TEST).collect::<Vec<_>>(),"hardware":(90000..90032).collect::<Vec<_>>()},"dt_s":DT,"substep_s":DT/SUBSTEPS as f64,"horizon_s":DT*HORIZON as f64,"task":"Reach","hardware":HW,"success":{"radius_mm":1000.*TOL_M,"speed_m_s":MAX_SPEED_M_S,"hold_s":DT*HOLD_TICKS as f64,"terminal_hold_required":true},"parameters":selected.weights.len(),"backend":"native Rust f64, scalar CPU","model":"MLP 9–24–24–3","budget":{"A_demo_updates":A_BC,"A_ppo_updates":A_PPO,"B_demo_updates":B_BC,"B_ppo_updates":B_PPO},"worst_zero_shot":{"seed":worst.1,"task":worst.2,"end_error_mm":worst.0},"files":{"episodes":"results.csv","table":"summary.json","experience":"trajectory.jsonl","hardware_pairs":"hardware-pairs.csv","replay_a":"a.json","replay_b":"b.json","weights":"late.json","selection":"selection.json"}});
    manifest["release"] = json!({
        "core":"werknull-core 0.1.0", "rustc":"1.97.1", "native_host":"aarch64-apple-darwin",
        "precision":"f64", "model_seed":selected.seed,"weight_layout":"contract.json",
        "hash_algorithm":"SHA-256 of model contract, fixed normalization and little-endian f64 weights; see contract.json"
    });
    manifest["selected_training_budget"] = match winner {
        "bc" => json!({"demo_env_steps":105000,"ppo_env_steps":0,"adam_updates":700}),
        "bc-ppo" => json!({"demo_env_steps":105000,"ppo_env_steps":18000,"adam_updates":1420}),
        "ppo-matched" => json!({"demo_env_steps":0,"ppo_env_steps":123000,"adam_updates":4920}),
        _ => json!({"demo_env_steps":0,"ppo_env_steps":18000,"adam_updates":720}),
    };
    manifest["reproduce"] = json!({
        "reference_config":"example-a.json","replay_command":"cargo run --locked --release -p werknull-study -- episode web/data/example-a.json /tmp/werknull-a.json",
        "all":"scripts/reproduce-study.sh","same_cpu_comparison":"cmp native numeric outputs; timing series excluded",
        "training_seeds":"seeds/{model_seed}/{method}-worlds.csv"
    });
    manifest["additional_studies"] = json!({"B_budget":"b-budget/summary.json","encoder_context":"history/summary.json","component_pairs":"interactions/summary.json","stationary_target":"equilibrium/summary.json","target_domain":"target-domain/summary.json","impulse":"impulse-response.json"});
    save(data.join("manifest.json"), &manifest)?;
    println!("Selected {winner}, hash {}", selected.hash());
    Ok(())
}
#[derive(serde::Deserialize)]
struct EpisodeConfig {
    schema: String,
    weights: String,
    arm: Arm,
    hardware: Hardware,
    seed: u64,
    task: Task,
    target: Option<[f64; 2]>,
}

fn run_config(path: &Path, output: &Path) -> Result<()> {
    let config: EpisodeConfig = serde_json::from_slice(&fs::read(path)?)?;
    if config.schema != SCHEMA || !config.hardware.valid() {
        return Err("Unsupported schema or hardware outside documented range".into());
    }
    if config
        .target
        .is_some_and(|[x, y]| !(0.23..=0.39).contains(&x) || !(0.14..=0.28).contains(&y))
    {
        return Err("Target outside shared workspace".into());
    }
    let model = read_model(path.parent().unwrap_or(Path::new(".")).join(config.weights))?;
    let replay = run_episode_target(
        &model,
        config.arm,
        config.hardware,
        config.seed,
        config.task,
        config.target,
    );
    save(output, &replay)?;
    println!("{}", serde_json::to_string(&replay.metrics)?);
    Ok(())
}

fn main() -> Result<()> {
    let args: Vec<String> = env::args().collect();
    let mode = args.get(1).map(String::as_str).unwrap_or("study");
    let dir = |default: &'static str| Path::new(args.get(2).map(String::as_str).unwrap_or(default));
    match mode {
        "study" => research(dir("web/data")),
        "target-domain" => target_domain::run(dir("web/data")),
        "equilibrium" => equilibrium::run(dir("web/data")),
        "diagnose" => diagnostics::run(dir("web/data")),
        "chronicle" => chronicle::run(dir("web/data")),
        "interactions" => interactions::run(dir("web/data")),
        "budget" => budget::run(dir("web/data/b-budget")),
        "history" => history::run(dir("web/data/history")),
        "bench" => bench::run(dir("web/data")),
        "pilot" => {
            let path = dir("target/werknull-pilot");
            let a = train(17, Arm::A, None, A_BC, A_PPO, path, "A")?;
            println!("Zero on B {:?}", validation(&a, Arm::B));
            train(17, Arm::B, Some(a), B_BC, B_PPO, path, "B")?;
            Ok(())
        }
        "first" => {
            let mut trainer = Trainer::new(17, Arm::A);
            let before = trainer.model().hash();
            let update = trainer.demonstrate();
            let replay = run_episode(&trainer.model(), Arm::A, HW, 77000, Task::Reach);
            save("web/data/first-frame.json", &replay)?;
            println!(
                "hash before {before}, after {}, gradient norm {:.6}, {} frames",
                trainer.model().hash(),
                update.grad_norm,
                replay.frames.len()
            );
            Ok(())
        }
        "resume" if args.len() == 6 => {
            let mut trainer: Trainer = serde_json::from_slice(&fs::read(&args[2])?)?;
            if !trainer.valid() {
                return Err("Invalid optimizer checkpoint".into());
            }
            let count: usize = args[4].parse()?;
            if !(1..=10000).contains(&count) {
                return Err("Choose 1..10000 rollout updates".into());
            }
            for _ in 0..count {
                match args[3].as_str() {
                    "bc" => trainer.demonstrate(),
                    "ppo" => trainer.update(),
                    _ => return Err("Choose bc or ppo".into()),
                };
            }
            save(&args[5], &trainer)?;
            println!(
                "{} optimizer steps, hash {}",
                trainer.model_ref().optimizer_steps,
                trainer.model_ref().hash()
            );
            Ok(())
        }
        "episode" if args.len() == 4 => run_config(Path::new(&args[2]), Path::new(&args[3])),
        "replay" if args.len() == 7 => {
            let model = read_model(&args[2])?;
            let arm = match args[3].as_str() {
                "A" => Arm::A,
                "B" => Arm::B,
                _ => return Err("Choose A or B".into()),
            };
            let task = match args[5].as_str() {
                "Reach" => Task::Reach,
                "Impulse" => Task::Impulse,
                _ => return Err("Choose Reach or Impulse".into()),
            };
            let replay = run_episode(&model, arm, HW, args[4].parse()?, task);
            save(&args[6], &replay)?;
            println!("{}", serde_json::to_string(&replay.metrics)?);
            Ok(())
        }
        "report" => {
            let path = dir("web/data");
            let selection: Value = serde_json::from_slice(&fs::read(path.join("selection.json"))?)?;
            report(
                path,
                selection["winner"]
                    .as_str()
                    .ok_or("No winner in selection")?,
            )
        }
        _ => Err("See docs/experiments.md for commands and input formats".into()),
    }
}
