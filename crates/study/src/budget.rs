use super::*;
use serde::Deserialize;
use std::fmt::Write;

const PLAN: &[u8] = include_bytes!("../../../web/data/b-budget/plan.json");

#[derive(Deserialize)]
struct Plan {
    model_seeds: Vec<u64>,
    #[serde(rename = "B_demonstration_rollout_budgets")]
    bc: Vec<usize>,
    #[serde(rename = "B_ppo_fork_budgets")]
    rl: Vec<usize>,
    #[serde(rename = "B_ppo_learning_rate")]
    rate: f64,
    evaluation_world_seeds_inclusive: [u64; 2],
}
#[derive(Default)]
struct Counts {
    // [BC budget][PPO fork][initialization][model seed][task].
    rows: Vec<Vec<Vec<Vec<[u32; 2]>>>>,
}
struct Outputs {
    episodes: String,
    checkpoints: Vec<Value>,
    worlds: String,
    runtime: Vec<Value>,
    counts: Counts,
}
impl Outputs {
    fn new(plan: &Plan) -> Self {
        Self{
            episodes:"model_seed,initialization,bc_rollouts,ppo_rollouts,world_seed,task,success,end_error_mm,time_to_stable_s,saturation_fraction,work_j\n".into(),
            checkpoints:Vec::new(),worlds:"model_seed,initialization,phase,bc_budget,iteration,world_seed,task\n".into(),runtime:Vec::new(),
            counts:Counts{rows:vec![vec![vec![vec![[0;2];plan.model_seeds.len()];2];plan.rl.len()];plan.bc.len()]},
        }
    }
    fn record_worlds(
        &mut self,
        seed: u64,
        label: &str,
        phase: &str,
        bc: usize,
        iter: usize,
        u: &Update,
    ) {
        for (world, task) in &u.worlds {
            writeln!(
                self.worlds,
                "{seed},{label},{phase},{bc},{iter},{world},{task:?}"
            )
            .unwrap();
        }
    }
}
fn evaluate_fork(
    out: &mut Outputs,
    dir: &Path,
    plan: &Plan,
    seed_index: usize,
    (bc_index, rl_index): (usize, usize),
    init_index: usize,
    model: &Model,
) -> Result<()> {
    let seed = plan.model_seeds[seed_index];
    let bc = plan.bc[bc_index];
    let rl = plan.rl[rl_index];
    let label = if init_index == 0 {
        "pretrained"
    } else {
        "fresh"
    };
    let weight_path = format!("weights/{seed}/{label}-{bc}-{rl}.json");
    save(dir.join(&weight_path), model)?;
    out.checkpoints.push(json!({"seed":seed,"initialization":label,"bc_rollouts":bc,"ppo_rollouts":rl,"weights":weight_path,"model_hash":model.hash(),"total_optimizer_steps":model.optimizer_steps}));
    for (j, task) in [Task::Reach, Task::Impulse].into_iter().enumerate() {
        for world in
            plan.evaluation_world_seeds_inclusive[0]..=plan.evaluation_world_seeds_inclusive[1]
        {
            let m = score(&Controller::Network(model), Arm::B, HW, world, task);
            out.counts.rows[bc_index][rl_index][init_index][seed_index][j] += u32::from(m.success);
            writeln!(
                out.episodes,
                "{seed},{label},{bc},{rl},{world},{task:?},{},{:.9},{},{:.9},{:.9}",
                u8::from(m.success),
                m.end_error_mm,
                fmt(m.time_to_stable_s),
                m.saturation_fraction,
                m.work_j
            )?;
        }
    }
    Ok(())
}
fn summary(plan: &Plan, counts: &Counts) -> Value {
    let mut curve = Vec::new();
    let mut thresholds = Vec::new();
    let n = plan.evaluation_world_seeds_inclusive[1] + 1 - plan.evaluation_world_seeds_inclusive[0];
    for (i, label) in ["pretrained", "fresh"].into_iter().enumerate() {
        for (r, ppo) in plan.rl.iter().enumerate() {
            let mut pass = Vec::new();
            for (b, budget) in plan.bc.iter().enumerate() {
                let by_seed = &counts.rows[b][r][i];
                let successes: u32 = by_seed.iter().flat_map(|c| c.iter()).sum();
                let over = by_seed
                    .iter()
                    .flatten()
                    .all(|x| u64::from(*x) * 10 >= 9 * n);
                pass.push(over);
                curve.push(json!({"initialization":label,"bc_rollouts":budget,"bc_steps":budget*150,"ppo_rollouts":ppo,"ppo_steps":ppo*300,
                    "b_optimizer_updates":budget+ppo*12,"successes":successes,"n":2*n*plan.model_seeds.len() as u64,"reach_impulse_successes_by_seed":by_seed,"all_seed_task_cells_ge90pct":over}));
            }
            let first = pass.iter().position(|&p| p).map(|j| plan.bc[j]);
            let sustained = (0..pass.len())
                .find(|&j| pass[j..].iter().all(|&p| p))
                .map(|j| plan.bc[j]);
            thresholds.push(json!({"initialization":label,"ppo_rollouts":ppo,"first_at_or_above":first,"first_sustained_across_observed_larger_budgets":sustained}));
        }
    }
    json!({"schema":"werknull.adaptation-budget.v1","model_seeds":plan.model_seeds,"n_worlds":n,"n_tasks":2,"curve":curve,"thresholds":thresholds,"conditions":"B, 12 Bit, 0 ms, 8 Nm, 0 kg","pretraining_env_steps":105000,"plan":"plan.json","raw":"episodes.csv","checkpoints":"checkpoints.json","training_worlds":"worlds.csv"})
}
pub fn run(dir: &Path) -> Result<()> {
    let plan: Plan = serde_json::from_slice(PLAN)?;
    fs::create_dir_all(dir)?;
    // Copy the versioned preregistration exactly, including its locking timestamp.
    fs::write(dir.join("plan.json"), PLAN)?;
    let mut out = Outputs::new(&plan);
    for (si, &seed) in plan.model_seeds.iter().enumerate() {
        let mut a = Trainer::new(seed, Arm::A);
        let start = Instant::now();
        for n in 1..=A_BC {
            let u = a.demonstrate();
            out.record_worlds(seed, "pretrained", "A-BC", 0, n, &u);
        }
        let a_s = start.elapsed().as_secs_f64();
        save(
            dir.join(format!("weights/{seed}/source-a.json")),
            a.model_ref(),
        )?;
        let mut warm = Trainer::from_model(seed, Arm::B, a.model());
        let mut fresh = Trainer::new(seed, Arm::B);
        let mut previous = 0;
        for (b, &budget) in plan.bc.iter().enumerate() {
            let start = Instant::now();
            for iteration in previous + 1..=budget {
                let wu = warm.demonstrate();
                let fu = fresh.demonstrate();
                if wu.worlds != fu.worlds {
                    return Err("B seed pairing failed during imitation".into());
                }
                out.record_worlds(seed, "pretrained", "B-BC", budget, iteration, &wu);
                out.record_worlds(seed, "fresh", "B-BC", budget, iteration, &fu);
            }
            let bc_both_s = start.elapsed().as_secs_f64();
            previous = budget;
            for (r, &rl) in plan.rl.iter().enumerate() {
                let mut w = warm.clone();
                let mut f = fresh.clone();
                let start = Instant::now();
                for it in 1..=rl {
                    let wu = w.ppo(plan.rate);
                    let fu = f.ppo(plan.rate);
                    if wu.worlds != fu.worlds {
                        return Err("B seed pairing failed during PPO".into());
                    }
                    out.record_worlds(seed, "pretrained", "B-PPO", budget, it, &wu);
                    out.record_worlds(seed, "fresh", "B-PPO", budget, it, &fu);
                }
                let rl_both_s = start.elapsed().as_secs_f64();
                evaluate_fork(&mut out, dir, &plan, si, (b, r), 0, w.model_ref())?;
                evaluate_fork(&mut out, dir, &plan, si, (b, r), 1, f.model_ref())?;
                out.runtime.push(json!({"seed":seed,"bc_budget":budget,"ppo_budget":rl,"pretraining_s":a_s,"both_b_imitation_increment_s":bc_both_s,"both_b_ppo_fork_s":rl_both_s}));
            }
        }
    }
    fs::write(dir.join("episodes.csv"), out.episodes)?;
    fs::write(dir.join("worlds.csv"), out.worlds)?;
    save(dir.join("runtime.json"), &out.runtime)?;
    save(dir.join("checkpoints.json"), &out.checkpoints)?;
    let results = summary(&plan, &out.counts);
    save(dir.join("summary.json"), &results)?;
    println!("B budget thresholds {}", results["thresholds"]);
    Ok(())
}
