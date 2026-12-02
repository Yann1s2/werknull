use crate::{Rng, OBS, SCHEMA};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const HID: usize = 24;
pub const OUT: usize = 3;
const L1: usize = HID * (OBS + 1);
const L2: usize = L1 + HID * (HID + 1);
pub const PARAMS: usize = L2 + OUT * (HID + 1);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Model {
    pub schema: String,
    pub seed: u64,
    pub optimizer_steps: u64,
    pub weights: Vec<f64>,
    pub normalization: String,
}
pub struct Tape {
    x: [f64; OBS],
    h: [f64; HID],
    k: [f64; HID],
    pub y: [f64; OUT],
}
/// Read-only activations of the same native forward pass used by a frozen policy.
#[derive(Serialize)]
pub struct Activity {
    pub observation: [f64; OBS],
    pub first: [f64; HID],
    pub second: [f64; HID],
    pub action: [f64; 2],
}
impl Tape {
    pub fn inspect(&self) -> Activity {
        Activity {
            observation: self.x,
            first: self.h,
            second: self.k,
            action: [self.y[0].tanh(), self.y[1].tanh()],
        }
    }
}
// Reverse-mode primitives. The dense operation and tanh register their own local
// pullbacks; layer dimensions are monomorphised and the tape stores only primals.
fn affine<const I: usize, const O: usize>(w: &[f64], x: &[f64; I]) -> [f64; O] {
    std::array::from_fn(|j| {
        let row = &w[j * (I + 1)..(j + 1) * (I + 1)];
        let mut v = row[I];
        for i in 0..I {
            v += row[i] * x[i];
        }
        v
    })
}
fn affine_bw<const I: usize, const O: usize>(
    w: &[f64],
    x: &[f64; I],
    dy: [f64; O],
    g: &mut [f64],
) -> [f64; I] {
    let mut dx = [0.; I];
    for (j, derivative) in dy.into_iter().enumerate() {
        let row = j * (I + 1);
        for i in 0..I {
            dx[i] += derivative * w[row + i];
            g[row + i] += derivative * x[i];
        }
        g[row + I] += derivative;
    }
    dx
}
fn tanh_bw<const N: usize>(dy: [f64; N], y: [f64; N]) -> [f64; N] {
    std::array::from_fn(|j| dy[j] * (1. - y[j] * y[j]))
}
impl Model {
    pub fn new(seed: u64) -> Self {
        let mut r = Rng(seed);
        let mut weights = vec![0.; PARAMS];
        for (start, ins, outs, gain) in
            [(0, OBS, HID, 1.), (L1, HID, HID, 1.), (L2, HID, OUT, 0.15)]
        {
            let s = gain * (6. / (ins + outs) as f64).sqrt();
            for j in 0..outs {
                for i in 0..ins {
                    weights[start + j * (ins + 1) + i] = r.between(-s, s);
                }
            }
        }
        Self {
            schema: SCHEMA.into(),
            seed,
            optimizer_steps: 0,
            weights,
            normalization: "fixed.si.v1".into(),
        }
    }
    pub fn valid(&self) -> bool {
        self.schema == SCHEMA
            && self.normalization == "fixed.si.v1"
            && self.weights.len() == PARAMS
            && self.weights.iter().all(|v| v.is_finite())
    }
    pub fn hash(&self) -> String {
        let mut h = Sha256::new();
        h.update(self.schema.as_bytes());
        h.update([0]);
        h.update(self.normalization.as_bytes());
        h.update([0]);
        for v in &self.weights {
            h.update(v.to_le_bytes());
        }
        format!("{:x}", h.finalize())
    }
    pub fn forward(&self, x: [f64; OBS]) -> Tape {
        let h = affine(&self.weights, &x).map(f64::tanh);
        let k = affine(&self.weights[L1..], &h).map(f64::tanh);
        let y = affine(&self.weights[L2..], &k);
        Tape { x, h, k, y }
    }
    pub fn backward(&self, t: &Tape, dy: [f64; OUT], g: &mut [f64]) {
        let dk = affine_bw(&self.weights[L2..], &t.k, dy, &mut g[L2..]);
        let dh = affine_bw(&self.weights[L1..], &t.h, tanh_bw(dk, t.k), &mut g[L1..]);
        affine_bw(&self.weights, &t.x, tanh_bw(dh, t.h), g);
    }
    pub fn action(&self, x: [f64; OBS]) -> [f64; 2] {
        let y = self.forward(x).y;
        [y[0].tanh(), y[1].tanh()]
    }
}

// Forward-mode scalar automatic differentiation of the PPO/BC objective.
// Three independent derivatives correspond to the network's two means and value.
#[derive(Clone, Copy)]
pub struct Dual {
    pub v: f64,
    pub d: [f64; OUT],
}
impl Dual {
    pub fn c(v: f64) -> Self {
        Self { v, d: [0.; OUT] }
    }
    pub fn input(v: f64, j: usize) -> Self {
        let mut r = Self::c(v);
        r.d[j] = 1.;
        r
    }
    pub fn exp(self) -> Self {
        let v = self.v.exp();
        Self {
            v,
            d: self.d.map(|a| a * v),
        }
    }
    pub fn sq(self) -> Self {
        self * self
    }
    pub fn clip(self, lo: f64, hi: f64) -> Self {
        if self.v < lo {
            Self::c(lo)
        } else if self.v > hi {
            Self::c(hi)
        } else {
            self
        }
    }
    pub fn min(self, other: Self) -> Self {
        if self.v <= other.v {
            self
        } else {
            other
        }
    }
}
impl std::ops::Add for Dual {
    type Output = Self;
    fn add(self, b: Self) -> Self {
        Self {
            v: self.v + b.v,
            d: std::array::from_fn(|i| self.d[i] + b.d[i]),
        }
    }
}
impl std::ops::Sub for Dual {
    type Output = Self;
    fn sub(self, b: Self) -> Self {
        Self {
            v: self.v - b.v,
            d: std::array::from_fn(|i| self.d[i] - b.d[i]),
        }
    }
}
#[expect(
    clippy::suspicious_arithmetic_impl,
    reason = "the product rule sums two derivative terms"
)]
impl std::ops::Mul for Dual {
    type Output = Self;
    fn mul(self, b: Self) -> Self {
        Self {
            v: self.v * b.v,
            d: std::array::from_fn(|i| self.d[i] * b.v + self.v * b.d[i]),
        }
    }
}
