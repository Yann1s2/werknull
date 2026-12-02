use crate::{Arm, Frame, Hardware, Model, Rng, Task, World, DT, HOLD_TICKS, HORIZON, OBS, SCHEMA};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Metrics {
    pub success: bool,
    pub end_error_mm: f64,
    pub time_to_stable_s: Option<f64>,
    pub saturation_fraction: f64,
    pub work_j: f64,
    pub terminal_hold_s: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Replay {
    pub schema: String,
    pub arm: Arm,
    pub task: Task,
    pub seed: u64,
    pub hardware: Hardware,
    pub link_m: [f64; 2],
    pub target_m: [f64; 2],
    pub dt_s: f64,
    pub model_hash: String,
    pub optimizer_steps: u64,
    pub frames: Vec<Frame>,
    pub metrics: Metrics,
}
pub fn metrics(w: &World) -> Metrics {
    let success = w.hold >= HOLD_TICKS;
    Metrics {
        success,
        end_error_mm: w.frame().error_mm,
        time_to_stable_s: if success {
            w.first_stable.map(|t| t as f64 * DT)
        } else {
            None
        },
        saturation_fraction: w.sat as f64 / (2 * w.tick).max(1) as f64,
        work_j: w.work_j,
        terminal_hold_s: w.hold as f64 * DT,
    }
}
pub fn run_episode(model: &Model, arm: Arm, hw: Hardware, seed: u64, task: Task) -> Replay {
    run_episode_target(model, arm, hw, seed, task, None)
}
pub fn run_episode_target(
    model: &Model,
    arm: Arm,
    hw: Hardware,
    seed: u64,
    task: Task,
    target: Option<[f64; 2]>,
) -> Replay {
    let mut w = World::new(arm, hw, seed, task);
    if let Some(p) = target {
        w.target = p;
    }
    let mut frames = vec![w.frame()];
    for _ in 0..HORIZON {
        w.step(model.action(w.observe()));
        frames.push(w.frame());
    }
    Replay {
        schema: SCHEMA.into(),
        arm,
        task,
        seed,
        hardware: hw,
        link_m: arm.body().length,
        target_m: w.target,
        dt_s: DT,
        model_hash: model.hash(),
        optimizer_steps: model.optimizer_steps,
        frames,
        metrics: metrics(&w),
    }
}
/// Frozen policy responses at each observation, including the final unexecuted response.
pub fn network_activity(
    model: &Model,
    arm: Arm,
    hw: Hardware,
    seed: u64,
    task: Task,
    target: Option<[f64; 2]>,
) -> Vec<crate::net::Activity> {
    let mut world = World::new(arm, hw, seed, task);
    if let Some(position) = target {
        world.target = position;
    }
    let mut result = Vec::with_capacity(HORIZON as usize + 1);
    for tick in 0..=HORIZON {
        let activity = model.forward(world.observe()).inspect();
        if tick < HORIZON {
            world.step(activity.action);
        }
        result.push(activity);
    }
    result
}
pub enum Controller<'a> {
    Network(&'a Model),
    Analytic,
    Random,
}
pub fn score(controller: &Controller, arm: Arm, hw: Hardware, seed: u64, task: Task) -> Metrics {
    score_target(controller, arm, hw, seed, task, None)
}
pub fn score_target(
    controller: &Controller,
    arm: Arm,
    hw: Hardware,
    seed: u64,
    task: Task,
    target: Option<[f64; 2]>,
) -> Metrics {
    let mut w = World::new(arm, hw, seed, task);
    if let Some(point) = target {
        w.target = point;
    }
    let mut r = Rng(seed ^ 0xb059);
    for _ in 0..HORIZON {
        let a = match controller {
            Controller::Network(m) => m.action(w.observe()),
            Controller::Analytic => w.expert(),
            Controller::Random => [r.between(-1., 1.), r.between(-1., 1.)],
        };
        w.step(a);
    }
    metrics(&w)
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Experience {
    pub schema: String,
    pub task: Task,
    pub tick: u32,
    pub obs: [f64; OBS],
    pub action: [f64; 2],
    pub next_obs: [f64; OBS],
    pub true_next: Frame,
    pub reward: f64,
    pub terminated: bool,
    pub truncated: bool,
}
pub fn trajectory(model: &Model, arm: Arm, hw: Hardware, seed: u64, task: Task) -> Vec<Experience> {
    let mut w = World::new(arm, hw, seed, task);
    (0..HORIZON)
        .map(|tick| {
            let obs = w.observe();
            let action = model.action(obs);
            let reward = w.step(action);
            Experience {
                schema: SCHEMA.into(),
                task,
                tick,
                obs,
                action,
                next_obs: w.observe(),
                true_next: w.frame(),
                reward,
                terminated: false,
                truncated: tick + 1 == HORIZON,
            }
        })
        .collect()
}
