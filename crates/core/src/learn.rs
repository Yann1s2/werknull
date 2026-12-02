use crate::net::{Dual, Model, PARAMS};
use crate::{Arm, Frame, Hardware, Rng, Task, World, HORIZON, OBS};
use serde::{Deserialize, Serialize};

const SIGMA: f64 = 0.18;
const GAMMA: f64 = 0.98;
const LAMBDA: f64 = 0.94;
pub const WORLDS: usize = 2;
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Update {
    pub env_steps: u64,
    pub optimizer_steps: u64,
    pub loss: f64,
    pub grad_norm: f64,
    pub frame: Frame,
    pub frames: Vec<Frame>,
    pub arm: Arm,
    pub task: Task,
    pub target_m: [f64; 2],
    pub world_seed: u64,
    #[serde(default)]
    pub worlds: Vec<(u64, Task)>,
    pub method: String,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Trainer {
    model: Model,
    pub arm: Arm,
    pub env_steps: u64,
    pub demo_steps: u64,
    pub rng: Rng,
    pub updates: u64,
    pub adam_step: u64,
    moments: Vec<f64>,
    variances: Vec<f64>,
    pub last_grad_norm: f64,
}
#[derive(Clone)]
struct Transition {
    x: [f64; OBS],
    z: [f64; 2],
    logp: f64,
    value: f64,
    reward: f64,
    adv: f64,
    ret: f64,
}

// Log |d tanh(z)/dz| in stable form. The fixed affine action-to-torque scale
// cancels in the likelihood ratio; density here is over normalized commands.
fn log_jac(z: f64) -> f64 {
    2. * (std::f64::consts::LN_2 - z.abs() - (-2. * z.abs()).exp().ln_1p())
}
fn normal_const() -> f64 {
    -(SIGMA * (2. * std::f64::consts::PI).sqrt()).ln()
}
fn logp(z: [f64; 2], mu: [f64; 2]) -> f64 {
    (0..2)
        .map(|i| normal_const() - 0.5 * ((z[i] - mu[i]) / SIGMA).powi(2) - log_jac(z[i]))
        .sum()
}
fn policy_loss(y: [f64; 3], s: &Transition) -> Dual {
    let u: [Dual; 3] = std::array::from_fn(|i| Dual::input(y[i], i));
    let mut p = Dual::c(0.);
    for (i, &mean) in u[..2].iter().enumerate() {
        p = p + Dual::c(normal_const() - log_jac(s.z[i]))
            - (Dual::c(s.z[i]) - mean).sq() * Dual::c(0.5 / (SIGMA * SIGMA));
    }
    let ratio = (p - Dual::c(s.logp)).exp();
    let a = Dual::c(s.adv);
    Dual::c(0.) - (ratio * a).min(ratio.clip(0.80, 1.20) * a)
        + (u[2] - Dual::c(s.ret)).sq() * Dual::c(0.05)
}
fn advantages(episode: &mut [Transition], mut next_value: f64) {
    let mut gae = 0.;
    for s in episode.iter_mut().rev() {
        let delta = s.reward + GAMMA * next_value - s.value;
        gae = delta + GAMMA * LAMBDA * gae;
        s.adv = gae;
        s.ret = gae + s.value;
        next_value = s.value;
    }
}
impl Trainer {
    pub fn new(seed: u64, arm: Arm) -> Self {
        Self::from_model(seed, arm, Model::new(seed))
    }
    pub fn from_model(seed: u64, arm: Arm, model: Model) -> Self {
        Self {
            model,
            arm,
            env_steps: 0,
            demo_steps: 0,
            rng: Rng(seed ^ 0x193cc901),
            updates: 0,
            adam_step: 0,
            moments: vec![0.; PARAMS],
            variances: vec![0.; PARAMS],
            last_grad_norm: 0.,
        }
    }
    pub fn model(&self) -> Model {
        self.model.clone()
    }
    /// A resumable checkpoint carries an entire Adam/RNG state at a rollout boundary.
    pub fn valid(&self) -> bool {
        self.model.valid()
            && self.moments.len() == PARAMS
            && self.variances.len() == PARAMS
            && self.moments.iter().all(|v| v.is_finite())
            && self.variances.iter().all(|v| v.is_finite() && *v >= 0.0)
            && self.last_grad_norm.is_finite()
            && self.demo_steps <= self.env_steps
            && self.adam_step <= self.model.optimizer_steps
    }
    pub fn model_ref(&self) -> &Model {
        &self.model
    }
    fn next_world(&mut self) -> (World, u64) {
        let seed = 1_000_000 + self.rng.next_u64() % 1_000_000_000;
        let task = if self.rng.unit() < 0.5 {
            Task::Reach
        } else {
            Task::Impulse
        };
        let spread = (0.55 + self.updates as f64 / 90.).min(1.);
        (
            World::curriculum(self.arm, Hardware::default(), seed, task, spread),
            seed,
        )
    }
    fn apply(&mut self, g: &mut [f64], weight: f64, rate: f64) {
        for v in g.iter_mut() {
            *v /= weight;
        }
        let norm = g.iter().map(|&v| v * v).sum::<f64>().sqrt();
        assert!(norm.is_finite(), "non-finite gradient");
        self.last_grad_norm = norm;
        self.adam_step += 1;
        self.model.optimizer_steps += 1;
        let c1 = 1. - 0.9_f64.powf(self.adam_step as f64);
        let c2 = 1. - 0.999_f64.powf(self.adam_step as f64);
        for (i, grad) in g.iter_mut().enumerate() {
            let d = *grad / norm.max(1.);
            self.moments[i] = 0.9 * self.moments[i] + 0.1 * d;
            self.variances[i] = 0.999 * self.variances[i] + 0.001 * d * d;
            self.model.weights[i] -=
                rate * (self.moments[i] / c1) / ((self.variances[i] / c2).sqrt() + 1e-8);
            *grad = 0.;
        }
    }
    pub fn demonstrate(&mut self) -> Update {
        self.demonstrate_observed(|_, _, _, _| {})
    }
    pub fn demonstrate_observed(
        &mut self,
        mut observe: impl FnMut(&Frame, [f64; 2], u64, Task),
    ) -> Update {
        let (mut world, seed) = self.next_world();
        let mut data = Vec::new();
        let mut loss = 0.;
        let mut frames = vec![world.frame()];
        observe(&frames[0], world.target, seed, world.task);
        for t in 0..HORIZON {
            let obs = world.observe();
            let expert = world.expert();
            let predicted = self.model.action(obs);
            let frac = if self.updates < 20 {
                0.
            } else if t % 60 < 25 {
                0.85
            } else {
                0.25
            };
            let action = std::array::from_fn(|i| {
                ((1. - frac) * expert[i] + frac * predicted[i] + 0.10 * self.rng.normal())
                    .clamp(-1., 1.)
            });
            data.push((obs, expert.map(f64::atanh)));
            world.step(action);
            let frame = world.frame();
            observe(&frame, world.target, seed, world.task);
            frames.push(frame);
        }
        let mut grad = vec![0.; PARAMS];
        for (obs, target) in data {
            let tape = self.model.forward(obs);
            let objective = ((Dual::input(tape.y[0], 0) - Dual::c(target[0])).sq()
                + (Dual::input(tape.y[1], 1) - Dual::c(target[1])).sq())
                * Dual::c(0.5);
            loss += objective.v;
            self.model.backward(&tape, objective.d, &mut grad);
        }
        self.apply(&mut grad, HORIZON as f64, 0.0017);
        self.demo_steps += HORIZON as u64;
        self.env_steps += HORIZON as u64;
        self.updates += 1;
        self.report(&world, frames, seed, loss / HORIZON as f64, "BC")
    }
    pub fn update(&mut self) -> Update {
        self.ppo(0.00045)
    }
    pub fn update_observed(&mut self, observe: impl FnMut(&Frame, [f64; 2], u64, Task)) -> Update {
        self.ppo_observed(0.00045, observe)
    }
    pub fn ppo(&mut self, rate: f64) -> Update {
        self.ppo_observed(rate, |_, _, _, _| {})
    }
    fn ppo_observed(
        &mut self,
        rate: f64,
        mut observe: impl FnMut(&Frame, [f64; 2], u64, Task),
    ) -> Update {
        let mut data = Vec::with_capacity(HORIZON as usize * WORLDS);
        let mut last = None;
        let mut worlds = Vec::with_capacity(WORLDS);
        for wi in 0..WORLDS {
            let (mut world, seed) = self.next_world();
            worlds.push((seed, world.task));
            let start = data.len();
            let mut frames = vec![world.frame()];
            if wi + 1 == WORLDS {
                observe(&frames[0], world.target, seed, world.task);
            }
            for _ in 0..HORIZON {
                let x = world.observe();
                let y = self.model.forward(x).y;
                let z = [
                    y[0] + SIGMA * self.rng.normal(),
                    y[1] + SIGMA * self.rng.normal(),
                ];
                let reward = world.step(z.map(f64::tanh));
                if wi + 1 == WORLDS {
                    let frame = world.frame();
                    observe(&frame, world.target, seed, world.task);
                    frames.push(frame);
                }
                data.push(Transition {
                    x,
                    z,
                    logp: logp(z, [y[0], y[1]]),
                    value: y[2],
                    reward,
                    adv: 0.,
                    ret: 0.,
                });
            }
            // The horizon is a time limit, never a terminal event. Bootstrap the
            // final observation before reset, then reset the GAE trace per world.
            advantages(&mut data[start..], self.model.forward(world.observe()).y[2]);
            last = Some((world, frames, seed));
        }
        let n = data.len() as f64;
        let mean = data.iter().map(|s| s.adv).sum::<f64>() / n;
        let sd = (data.iter().map(|s| (s.adv - mean).powi(2)).sum::<f64>() / n + 1e-8).sqrt();
        for s in &mut data {
            s.adv = (s.adv - mean) / sd;
        }
        let mut grad = vec![0.; PARAMS];
        let mut loss = 0.;
        for _ in 0..3 {
            for i in (1..data.len()).rev() {
                let j = self.rng.next_u64() as usize % (i + 1);
                data.swap(i, j);
            }
            for batch in data.chunks(75) {
                for s in batch {
                    let tape = self.model.forward(s.x);
                    let l = policy_loss(tape.y, s);
                    loss += l.v;
                    self.model.backward(&tape, l.d, &mut grad);
                }
                self.apply(&mut grad, batch.len() as f64, rate);
            }
        }
        self.updates += 1;
        self.env_steps += data.len() as u64;
        let (world, frames, seed) = last.unwrap();
        let mut update = self.report(&world, frames, seed, loss / (3. * n), "PPO");
        update.worlds = worlds;
        update
    }
    fn report(&self, w: &World, frames: Vec<Frame>, seed: u64, loss: f64, method: &str) -> Update {
        Update {
            env_steps: self.env_steps,
            optimizer_steps: self.model.optimizer_steps,
            loss,
            grad_norm: self.last_grad_norm,
            frame: w.frame(),
            frames,
            arm: w.arm,
            task: w.task,
            target_m: w.target,
            world_seed: seed,
            worlds: vec![(seed, w.task)],
            method: method.into(),
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn time_limit_bootstraps_without_crossing_reset() {
        let mut s = [Transition {
            x: [0.; OBS],
            z: [0.; 2],
            logp: 0.,
            value: 2.,
            reward: 1.,
            adv: 0.,
            ret: 0.,
        }];
        advantages(&mut s, 3.);
        assert!((s[0].ret - (1. + GAMMA * 3.)).abs() < 1e-12);
    }
    #[test]
    fn clipped_policy_gradient_is_zero_past_bound() {
        let z = [0., 0.];
        let mut s = Transition {
            x: [0.; OBS],
            z,
            logp: logp(z, [0.; 2]) - 1.,
            value: 0.,
            reward: 0.,
            adv: 1.,
            ret: 0.,
        };
        let l = policy_loss([0.03, 0.02, 0.], &s);
        assert_eq!(l.d, [0.; 3]);
        s.adv = -1.;
        assert!(policy_loss([0.03, 0.02, 0.], &s).d[0].abs() > 0.);
    }
}
