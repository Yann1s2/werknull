use serde::{Deserialize, Serialize};
use std::f64::consts::TAU;

pub const SCHEMA: &str = "werknull.2r.v1";
pub const DT: f64 = 0.020;
pub const SUBSTEPS: usize = 4;
pub const HORIZON: u32 = 150;
pub const OBS: usize = 9;
pub const SCALE_NM: [f64; 2] = [10., 4.5];
pub const TOL_M: f64 = 0.020;
pub const MAX_SPEED_M_S: f64 = 0.085;
pub const HOLD_TICKS: u32 = 15;
const HIST: usize = 66;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub enum Arm {
    A,
    B,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub enum Task {
    Reach,
    Impulse,
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub struct Hardware {
    pub torque_nm: f64,
    pub encoder_bits: u8,
    pub delay_ms: u16,
    pub payload_kg: f64,
}
impl Default for Hardware {
    fn default() -> Self {
        Self {
            torque_nm: 8.,
            encoder_bits: 12,
            delay_ms: 0,
            payload_kg: 0.,
        }
    }
}
impl Hardware {
    pub fn valid(self) -> bool {
        (0.0..=16.).contains(&self.torque_nm)
            && (2..=20).contains(&self.encoder_bits)
            && self.delay_ms <= 300
            && (0.0..=2.).contains(&self.payload_kg)
    }
}
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Rng(pub u64);
impl Rng {
    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    pub fn unit(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64 + 0.5) / (1u64 << 53) as f64
    }
    pub fn between(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.unit()
    }
    pub fn normal(&mut self) -> f64 {
        (-2. * self.unit().ln()).sqrt() * (TAU * self.unit()).cos()
    }
}
#[derive(Clone, Copy, Debug)]
pub struct Body {
    pub length: [f64; 2],
    pub mass: [f64; 2],
    pub com: [f64; 2],
    pub inertia: [f64; 2],
    pub damping: [f64; 2],
}
impl Arm {
    pub fn body(self) -> Body {
        let (length, mass, com_ratio, rotor, damping) = match self {
            Self::A => (
                [0.28, 0.23],
                [0.78, 0.44],
                [0.48, 0.48],
                [0.008, 0.004],
                [0.18, 0.095],
            ),
            Self::B => (
                [0.32, 0.26],
                [0.91, 0.52],
                [0.52, 0.55],
                [0.012, 0.006],
                [0.22, 0.105],
            ),
        };
        Body {
            length,
            mass,
            com: [length[0] * com_ratio[0], length[1] * com_ratio[1]],
            inertia: [
                mass[0] * length[0] * length[0] / 12. + rotor[0],
                mass[1] * length[1] * length[1] / 12. + rotor[1],
            ],
            damping,
        }
    }
}
pub fn fk(q: [f64; 2], l: [f64; 2]) -> [f64; 2] {
    let (s, c) = q[0].sin_cos();
    let (s2, c2) = (q[0] + q[1]).sin_cos();
    [l[0] * c + l[1] * c2, l[0] * s + l[1] * s2]
}
fn ik(point: [f64; 2], l: [f64; 2]) -> [f64; 2] {
    let [x, y] = point;
    let q2 = -((x * x + y * y - l[0] * l[0] - l[1] * l[1]) / (2. * l[0] * l[1]))
        .clamp(-1., 1.)
        .acos();
    [
        y.atan2(x) - (l[1] * q2.sin()).atan2(l[0] + l[1] * q2.cos()),
        q2,
    ]
}
pub fn quantize(v: f64, bits: u8) -> f64 {
    let quantum = TAU / (1u32 << bits) as f64;
    (v / quantum).round() * quantum
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Frame {
    pub tick: u32,
    pub t_s: f64,
    pub q_rad: [f64; 2],
    pub dq_rad_s: [f64; 2],
    pub encoder_rad: [f64; 2],
    pub requested_nm: [f64; 2],
    pub delivered_nm: [f64; 2],
    pub tip_m: [f64; 2],
    pub error_mm: f64,
    pub speed_m_s: f64,
}
#[derive(Clone)]
pub struct World {
    pub arm: Arm,
    pub task: Task,
    pub hw: Hardware,
    pub target: [f64; 2],
    pub tick: u32,
    pub q: [f64; 2],
    pub dq: [f64; 2],
    pub cmd: [f64; 2],
    pub motor: [f64; 2],
    pub work_j: f64,
    pub sat: u32,
    pub hold: u32,
    pub first_stable: Option<u32>,
    hist: [[f64; 2]; HIST],
    head: usize,
    body: Body,
}
impl World {
    pub fn new(arm: Arm, hw: Hardware, seed: u64, task: Task) -> Self {
        Self::curriculum(arm, hw, seed, task, 1.)
    }
    pub fn curriculum(arm: Arm, hw: Hardware, seed: u64, task: Task, spread: f64) -> Self {
        assert!(hw.valid());
        let mut r = Rng(seed);
        let target = [r.between(0.23, 0.39), r.between(0.14, 0.28)];
        let start = [r.between(1.1, 1.7), r.between(-2.25, -1.30)];
        let desired = ik(target, Arm::A.body().length);
        let q = std::array::from_fn(|i| desired[i] + (start[i] - desired[i]) * spread);
        Self {
            arm,
            task,
            hw,
            target,
            tick: 0,
            q,
            dq: [0.; 2],
            cmd: [0.; 2],
            motor: [0.; 2],
            work_j: 0.,
            sat: 0,
            hold: 0,
            first_stable: None,
            hist: [q; HIST],
            head: 0,
            body: arm.body(),
        }
    }
    /// Set a new, stationary robot exactly on its seeded target. The second output is
    /// the simulator's required static joint torque, available only to the evaluator.
    pub fn stationary_target(arm: Arm, hw: Hardware, seed: u64, task: Task) -> (Self, [f64; 2]) {
        let mut world = Self::new(arm, hw, seed, task);
        world.q = ik(world.target, world.body.length);
        world.hist.fill(world.q);
        let (_, holding_torque) = world.dynamics();
        (world, holding_torque)
    }

    pub fn observe(&self) -> [f64; OBS] {
        let q = self.sense(0);
        let old = self.sense(20);
        let tip = fk(q, self.body.length);
        [
            q[0].sin(),
            q[0].cos(),
            q[1].sin(),
            q[1].cos(),
            (q[0] - old[0]) / DT / 5.,
            (q[1] - old[1]) / DT / 5.,
            (self.target[0] - tip[0]) * 6.,
            (self.target[1] - tip[1]) * 6.,
            if self.task == Task::Impulse { 1. } else { 0. },
        ]
    }
    pub fn sense(&self, extra_ms: usize) -> [f64; 2] {
        let delay = self.hw.delay_ms as usize + extra_ms;
        let idx = (self.head + HIST - delay / 5) % HIST;
        let prev = (idx + HIST - 1) % HIST;
        let f = (delay % 5) as f64 / 5.;
        std::array::from_fn(|j| {
            quantize(
                self.hist[idx][j] * (1. - f) + self.hist[prev][j] * f,
                self.hw.encoder_bits,
            )
        })
    }
    // M(q) qdd = tau - bias(q,dq). Uniform rods plus distributed housing inertia
    // and a point payload at the tool. Both joint coordinates are positive counter-clockwise.
    fn dynamics(&self) -> ([f64; 3], [f64; 2]) {
        let b = &self.body;
        let [l, k] = b.length;
        let [m, n] = b.mass;
        let [a, c] = b.com;
        let p = self.hw.payload_kg;
        let h = (n * c + p * k) * l;
        let base = b.inertia[1] + n * c * c + p * k * k;
        let coupling = h * self.q[1].cos();
        let mat = [
            b.inertia[0] + m * a * a + (n + p) * l * l + base + 2. * coupling,
            base + coupling,
            base,
        ];
        let grav2 = 9.81 * (n * c + p * k) * (self.q[0] + self.q[1]).cos();
        let bias = [
            9.81 * (m * a + (n + p) * l) * self.q[0].cos() + grav2
                - h * self.q[1].sin() * self.dq[1] * (2. * self.dq[0] + self.dq[1])
                + b.damping[0] * self.dq[0],
            grav2 + h * self.q[1].sin() * self.dq[0] * self.dq[0] + b.damping[1] * self.dq[1],
        ];
        (mat, bias)
    }
    pub fn expert(&self) -> [f64; 2] {
        let goal = ik(self.target, self.body.length);
        let (m, bias) = self.dynamics();
        let a: [f64; 2] = std::array::from_fn(|i| 52. * (goal[i] - self.q[i]) - 14.5 * self.dq[i]);
        [
            (bias[0] + m[0] * a[0] + m[1] * a[1]) / SCALE_NM[0],
            (bias[1] + m[1] * a[0] + m[2] * a[1]) / SCALE_NM[1],
        ]
        .map(|v| v.clamp(-0.97, 0.97))
    }
    pub fn frame(&self) -> Frame {
        let tip = fk(self.q, self.body.length);
        let [l, k] = self.body.length;
        let [v, w] = self.dq;
        let (s, c) = self.q[0].sin_cos();
        let (t, d) = (self.q[0] + self.q[1]).sin_cos();
        Frame {
            tick: self.tick,
            t_s: self.tick as f64 * DT,
            q_rad: self.q,
            dq_rad_s: self.dq,
            encoder_rad: self.sense(0),
            requested_nm: self.cmd,
            delivered_nm: self.motor,
            tip_m: tip,
            error_mm: 1000. * (tip[0] - self.target[0]).hypot(tip[1] - self.target[1]),
            speed_m_s: (-l * s * v - k * t * (v + w)).hypot(l * c * v + k * d * (v + w)),
        }
    }
    pub fn step(&mut self, action: [f64; 2]) -> f64 {
        self.cmd = std::array::from_fn(|i| action[i].clamp(-1., 1.) * SCALE_NM[i]);
        self.motor = std::array::from_fn(|i| {
            let limit = self.hw.torque_nm * if i == 0 { 1. } else { 0.45 };
            self.cmd[i].clamp(-limit, limit)
        });
        self.sat += (0..2)
            .filter(|&i| (self.motor[i] - self.cmd[i]).abs() > 1e-10)
            .count() as u32;
        let ext = if self.task == Task::Impulse && (60..65).contains(&self.tick) {
            [2.4, -1.2]
        } else {
            [0., 0.]
        };
        let dt = DT / SUBSTEPS as f64;
        for _ in 0..SUBSTEPS {
            let (m, b) = self.dynamics();
            let det = m[0] * m[2] - m[1] * m[1];
            let u = [self.motor[0] + ext[0] - b[0], self.motor[1] + ext[1] - b[1]];
            let dd = [
                (m[2] * u[0] - m[1] * u[1]) / det,
                (-m[1] * u[0] + m[0] * u[1]) / det,
            ];
            for i in 0..2 {
                let old = self.q[i];
                self.dq[i] += dd[i] * dt;
                self.q[i] += self.dq[i] * dt;
                let (lo, hi) = [(-0.4, 2.65), (-2.8, 0.10)][i];
                if self.q[i] < lo || self.q[i] > hi {
                    self.q[i] = self.q[i].clamp(lo, hi);
                    self.dq[i] = 0.;
                }
                self.work_j += (self.motor[i] * (self.q[i] - old)).abs();
            }
            self.head = (self.head + 1) % HIST;
            self.hist[self.head] = self.q;
        }
        self.tick += 1;
        let f = self.frame();
        let eligible = self.task == Task::Reach || self.tick > 65;
        if eligible && f.error_mm <= 1000. * TOL_M && f.speed_m_s <= MAX_SPEED_M_S {
            self.hold += 1;
            if self.hold == HOLD_TICKS && self.first_stable.is_none() {
                self.first_stable = Some(self.tick);
            }
        } else {
            self.hold = 0;
        }
        0.3 - f.error_mm * 0.006
            - 0.15 * f.speed_m_s.min(4.)
            - 0.008 * (action[0].powi(2) + action[1].powi(2))
    }
}
