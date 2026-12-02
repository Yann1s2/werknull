// A controlled delayed-encoder study. All training, differentiation and
// closed-loop evaluation run in this Rust executable.
use super::*;
use serde::{Deserialize, Serialize};
use std::array::from_fn;
const T: usize = 8;
const I: usize = 11; // 9 sensors, preceding normalized motor command
const D: usize = 12;
const F: usize = 24;
const O: usize = 11; // 2 latent motor means plus 9 predicted sensor deltas
const TRAIN_WORLDS: usize = 192;
const PRETRAIN: usize = 512;
const CLONING: usize = 1536;
const BATCH: usize = 48;
const DELAY: u16 = 100;
const TRAIN_START: u64 = 2_000_000_000;
const HOLDOUT_START: u64 = 95_000;
type Tokens = [[f64; I]; T];
const EMB: usize = 0;
const POS: usize = EMB + D * (I + 1);
const Q: usize = POS + T * D;
const K: usize = Q + D * (D + 1);
const V: usize = K + D * (D + 1);
const PROJ: usize = V + D * (D + 1);
const FF1: usize = PROJ + D * (D + 1);
const FF2: usize = FF1 + F * (D + 1);
const HEAD: usize = FF2 + D * (F + 1);
const ATT_PARAMS: usize = HEAD + O * (D + 1);
const MLP1: usize = 13 * (T * I + 1);
const MLP2: usize = MLP1 + 18 * (13 + 1);
const MLP_PARAMS: usize = MLP2 + O * (18 + 1);
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub enum Kind {
    Attention,
    Stacked,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SequenceModel {
    schema: String,
    kind: Kind,
    seed: u64,
    context: usize,
    weights: Vec<f64>,
}
#[derive(Clone)]
struct Sample {
    tokens: Tokens,
    action: [f64; 2],
    future: [f64; OBS],
}
pub struct AttentionTape {
    emb: [[f64; D]; T],
    k: [[f64; D]; T],
    v: [[f64; D]; T],
    q: [f64; D],
    p: [f64; T],
    sum: [f64; D],
    res: [f64; D],
    ff: [f64; F],
    h: [f64; D],
    out: [f64; O],
}
struct StackedTape {
    h: [f64; 13],
    k: [f64; 18],
    out: [f64; O],
}
fn linear<const N: usize, const M: usize>(
    weights: &[f64],
    offset: usize,
    x: &[f64; N],
) -> [f64; M] {
    from_fn(|i| {
        let w = &weights[offset + i * (N + 1)..offset + (i + 1) * (N + 1)];
        let mut z = w[N];
        for j in 0..N {
            z += w[j] * x[j];
        }
        z
    })
}
fn bw<const N: usize, const M: usize>(
    weights: &[f64],
    offset: usize,
    x: &[f64; N],
    dy: [f64; M],
    g: &mut [f64],
) -> [f64; N] {
    let mut dx = [0.; N];
    for (i, derivative) in dy.into_iter().enumerate() {
        let z = offset + i * (N + 1);
        g[z + N] += derivative;
        for j in 0..N {
            g[z + j] += x[j] * derivative;
            dx[j] += weights[z + j] * derivative;
        }
    }
    dx
}
fn tanh_bw<const N: usize>(dy: [f64; N], y: [f64; N]) -> [f64; N] {
    from_fn(|i| dy[i] * (1. - y[i] * y[i]))
}
fn add<const N: usize>(a: [f64; N], b: [f64; N]) -> [f64; N] {
    from_fn(|i| a[i] + b[i])
}
fn dot<const N: usize>(a: [f64; N], b: [f64; N]) -> f64 {
    a.into_iter().zip(b).map(|(u, v)| u * v).sum()
}
fn flatten(t: &Tokens) -> [f64; T * I] {
    from_fn(|j| t[j / I][j % I])
}
impl SequenceModel {
    fn new(kind: Kind, seed: u64) -> Self {
        let mut rng = Rng(seed);
        let mut weights = vec![
            0.;
            if kind == Kind::Attention {
                ATT_PARAMS
            } else {
                MLP_PARAMS
            }
        ];
        let shape = match kind {
            Kind::Attention => vec![
                (EMB, I, D),
                (Q, D, D),
                (K, D, D),
                (V, D, D),
                (PROJ, D, D),
                (FF1, D, F),
                (FF2, F, D),
                (HEAD, D, O),
            ],
            Kind::Stacked => vec![(0, T * I, 13), (MLP1, 13, 18), (MLP2, 18, O)],
        };
        for (offset, n, m) in shape {
            let scale = (6. / (n + m) as f64).sqrt();
            for j in 0..m {
                for i in 0..n {
                    weights[offset + j * (n + 1) + i] = rng.between(-scale, scale);
                }
            }
        }
        if kind == Kind::Attention {
            for coefficient in &mut weights[POS..Q] {
                *coefficient = rng.between(-0.04, 0.04);
            }
        }
        Self {
            schema: "werknull.context.v1".into(),
            kind,
            seed,
            context: T,
            weights,
        }
    }
    fn att(&self, x: &Tokens) -> AttentionTape {
        let w = &self.weights;
        let emb = from_fn(|t| {
            let z: [f64; D] = linear(w, EMB, &x[t]);
            from_fn(|i| z[i] + w[POS + t * D + i])
        });
        let q = linear(w, Q, &emb[T - 1]);
        let k = from_fn(|t| linear(w, K, &emb[t]));
        let v = from_fn(|t| linear(w, V, &emb[t]));
        // This single causal block only needs the final token for prediction.
        // Its query sees all eight tokens up to the current time.
        let logits: [f64; T] = from_fn(|t| dot(q, k[t]) / (D as f64).sqrt());
        let max = logits.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let un = logits.map(|l| (l - max).exp());
        let denom = un.iter().sum::<f64>();
        let p = un.map(|v| v / denom);
        let sum = from_fn(|j| (0..T).map(|t| p[t] * v[t][j]).sum());
        let res = add(emb[T - 1], linear(w, PROJ, &sum));
        let ff = linear(w, FF1, &res).map(f64::tanh);
        let h = add(res, linear(w, FF2, &ff));
        let out = linear(w, HEAD, &h);
        AttentionTape {
            emb,
            k,
            v,
            q,
            p,
            sum,
            res,
            ff,
            h,
            out,
        }
    }
    fn att_bw(&self, x: &Tokens, t: &AttentionTape, dy: [f64; O], g: &mut [f64]) {
        let w = &self.weights;
        let dh = bw(w, HEAD, &t.h, dy, g);
        let dff = bw(w, FF2, &t.ff, dh, g);
        let dr = add(dh, bw(w, FF1, &t.res, tanh_bw(dff, t.ff), g));
        let ds = bw(w, PROJ, &t.sum, dr, g);
        let dp: [f64; T] = from_fn(|j| dot(ds, t.v[j]));
        let mean = dot(dp, t.p);
        let dlogits = from_fn::<_, T, _>(|j| t.p[j] * (dp[j] - mean) / (D as f64).sqrt());
        let mut dq = [0.; D];
        let mut de = [[0.; D]; T];
        de[T - 1] = dr;
        for j in 0..T {
            let dv = ds.map(|d| d * t.p[j]);
            let dk = t.q.map(|v| v * dlogits[j]);
            dq = add(dq, t.k[j].map(|v| v * dlogits[j]));
            de[j] = add(
                de[j],
                add(bw(w, K, &t.emb[j], dk, g), bw(w, V, &t.emb[j], dv, g)),
            );
        }
        de[T - 1] = add(de[T - 1], bw(w, Q, &t.emb[T - 1], dq, g));
        for j in 0..T {
            bw(w, EMB, &x[j], de[j], g);
            for i in 0..D {
                g[POS + j * D + i] += de[j][i];
            }
        }
    }
    fn stacked(&self, x: &Tokens) -> StackedTape {
        let w = &self.weights;
        let h = linear(w, 0, &flatten(x)).map(f64::tanh);
        let k = linear(w, MLP1, &h).map(f64::tanh);
        let out = linear(w, MLP2, &k);
        StackedTape { h, k, out }
    }
    fn stacked_bw(&self, x: &Tokens, t: &StackedTape, dy: [f64; O], g: &mut [f64]) {
        let w = &self.weights;
        let dk = bw(w, MLP2, &t.k, dy, g);
        let dh = bw(w, MLP1, &t.h, tanh_bw(dk, t.k), g);
        bw(w, 0, &flatten(x), tanh_bw(dh, t.h), g);
    }
    fn outputs(&self, x: &Tokens) -> [f64; O] {
        match self.kind {
            Kind::Attention => self.att(x).out,
            Kind::Stacked => self.stacked(x).out,
        }
    }
    fn action(&self, x: &Tokens) -> [f64; 2] {
        let y = self.outputs(x);
        [y[0].tanh(), y[1].tanh()]
    }
}
fn token(obs: [f64; OBS], previous: [f64; 2]) -> [f64; I] {
    from_fn(|j| if j < OBS { obs[j] } else { previous[j - OBS] })
}
fn advance(t: &mut Tokens, next: [f64; I]) {
    t.rotate_left(1);
    t[T - 1] = next;
}
fn dataset() -> Vec<Sample> {
    // Observation at t contains u(t-1). The label u(t) and future sensor
    // values never appear as model inputs when predicting this command.
    let mut data = Vec::with_capacity(TRAIN_WORLDS * HORIZON as usize);
    for episode in 0..TRAIN_WORLDS {
        let seed = TRAIN_START + episode as u64;
        let task = if episode % 2 == 0 {
            Task::Reach
        } else {
            Task::Impulse
        };
        let mut w = World::new(
            Arm::A,
            Hardware {
                delay_ms: DELAY,
                ..HW
            },
            seed,
            task,
        );
        let mut rng = Rng(seed ^ 0x88128853);
        let mut tokens = [token(w.observe(), [0.; 2]); T];
        for _ in 0..HORIZON {
            let obs = w.observe();
            let expert = w.expert();
            let u = expert.map(|x| (x + 0.13 * rng.normal()).clamp(-1., 1.));
            w.step(u);
            let next = w.observe();
            let delta = from_fn(|j| (next[j] - obs[j]) * 4.);
            data.push(Sample {
                tokens,
                action: expert.map(f64::atanh),
                future: delta,
            });
            advance(&mut tokens, token(next, u));
        }
    }
    data
}
fn gradient(y: [f64; O], s: &Sample, pretrain: bool) -> (f64, [f64; O]) {
    let mut d = [0.; O];
    let mut loss = 0.;
    for i in 0..O {
        if pretrain != (i >= 2) {
            continue;
        }
        let target = if i < 2 { s.action[i] } else { s.future[i - 2] };
        let count = if pretrain { OBS as f64 } else { 2. };
        let err = y[i] - target;
        d[i] = err / count;
        loss += 0.5 * err * err / count;
    }
    (loss, d)
}
fn training(kind: Kind, seed: u64, data: &[Sample]) -> (SequenceModel, Vec<Value>) {
    let mut net = SequenceModel::new(kind, seed);
    let n = net.weights.len();
    let mut g = vec![0.; n];
    let mut m = vec![0.; n];
    let mut v = vec![0.; n];
    let mut random = Rng(seed ^ 0xa41282);
    let mut history = Vec::new();
    let start = Instant::now();
    for update in 0..PRETRAIN + CLONING {
        let phase = update < PRETRAIN;
        // Reset moments at objective transition. Both methods receive identical
        // minibatch indices, labels, update counts and nominal learning rates.
        if update == PRETRAIN {
            m.fill(0.);
            v.fill(0.);
        }
        let t = if phase {
            update + 1
        } else {
            update + 1 - PRETRAIN
        };
        let mut loss = 0.;
        for _ in 0..BATCH {
            let s = &data[random.next_u64() as usize % data.len()];
            loss += match kind {
                Kind::Attention => {
                    let tape = net.att(&s.tokens);
                    let (loss, d) = gradient(tape.out, s, phase);
                    net.att_bw(&s.tokens, &tape, d, &mut g);
                    loss
                }
                Kind::Stacked => {
                    let tape = net.stacked(&s.tokens);
                    let (loss, d) = gradient(tape.out, s, phase);
                    net.stacked_bw(&s.tokens, &tape, d, &mut g);
                    loss
                }
            };
        }
        let rate = if phase { 0.001 } else { 0.0008 };
        let clip = (g.iter().map(|v| (v / BATCH as f64).powi(2)).sum::<f64>())
            .sqrt()
            .max(1.);
        let c1 = 1. - 0.9f64.powi(t as i32);
        let c2 = 1. - 0.999f64.powi(t as i32);
        for i in 0..n {
            let grad = g[i] / (BATCH as f64 * clip);
            m[i] = 0.9 * m[i] + 0.1 * grad;
            v[i] = 0.999 * v[i] + 0.001 * grad * grad;
            net.weights[i] -= rate * (m[i] / c1) / ((v[i] / c2).sqrt() + 1e-8);
            g[i] = 0.;
        }
        if (update + 1) % 256 == 0 {
            history.push(json!({"update":update+1,"phase":if phase{"next_sensor"}else{"expert_action"},"batch_mse_half":loss/BATCH as f64,"elapsed_s":start.elapsed().as_secs_f64()}));
        }
    }
    (net, history)
}
fn rollout(m: &SequenceModel, arm: Arm, delay: u16, seed: u64, task: Task) -> Metrics {
    let mut w = World::new(
        arm,
        Hardware {
            delay_ms: delay,
            ..HW
        },
        seed,
        task,
    );
    let mut tokens = [token(w.observe(), [0.; 2]); T];
    for _ in 0..HORIZON {
        let a = m.action(&tokens);
        w.step(a);
        advance(&mut tokens, token(w.observe(), a));
    }
    metrics(&w)
}
pub fn run(dir: &Path) -> Result<()> {
    let data = dataset();
    let mut table = Vec::new();
    let mut raw=String::from("model_seed,architecture,arm,delay_ms,world_seed,task,success,end_error_mm,work_j,time_to_stable_s\n");
    for seed in SEEDS {
        for kind in [Kind::Attention, Kind::Stacked] {
            let (model, history) = training(kind, seed, &data);
            let label = if kind == Kind::Attention {
                "attention"
            } else {
                "stacked"
            };
            save(dir.join(format!("{label}-{seed}.json")), &model)?;
            save(dir.join(format!("{label}-{seed}-history.json")), &history)?;
            for arm in [Arm::A, Arm::B] {
                for delay in [0, DELAY] {
                    let mut wins = 0;
                    let mut error = 0.;
                    for world_seed in HOLDOUT_START..HOLDOUT_START + 32 {
                        for task in [Task::Reach, Task::Impulse] {
                            let result = rollout(&model, arm, delay, world_seed, task);
                            wins += usize::from(result.success);
                            error += result.end_error_mm;
                            raw.push_str(&format!("{seed},{label},{arm:?},{delay},{world_seed},{task:?},{},{:.9},{:.9},{}\n",u8::from(result.success),result.end_error_mm,result.work_j,fmt(result.time_to_stable_s)));
                        }
                    }
                    table.push(json!({"model_seed":seed,"architecture":label,"arm":arm,"delay_ms":delay,"successes":wins,"n":64,"mean_end_error_mm":error/64.}));
                    println!("history {seed} {label} {arm:?} {delay} ms: {wins}/64");
                }
            }
        }
    }
    fs::write(dir.join("episodes.csv"), raw)?;
    save(
        dir.join("summary.json"),
        &json!({"schema":"werknull.context.v1","models":{"attention_parameters":ATT_PARAMS,"stacked_parameters":MLP_PARAMS},"context":T,"input_width":I,"token_interval_ms":20,"train_delay_ms":DELAY,"train_arm":"A","train_worlds":TRAIN_WORLDS,"train_seed_start":TRAIN_START,"data_transitions":data.len(),"predicted_sensor_updates":PRETRAIN,"imitation_updates":CLONING,"batch":BATCH,"seed_sampling":"same indices for both models","test_world_seeds":(HOLDOUT_START..HOLDOUT_START+32).collect::<Vec<_>>(),"results":table}),
    )?;
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn both_history_gradients_agree_with_numeric_derivatives() {
        let mut r = Rng(117);
        let x = from_fn(|_| from_fn(|_| r.between(-1., 1.)));
        for kind in [Kind::Attention, Kind::Stacked] {
            let m = SequenceModel::new(kind, 17);
            let mut g = vec![0.; m.weights.len()];
            let dy = from_fn(|_| r.between(-1., 1.));
            match kind {
                Kind::Attention => m.att_bw(&x, &m.att(&x), dy, &mut g),
                Kind::Stacked => m.stacked_bw(&x, &m.stacked(&x), dy, &mut g),
            };
            for idx in (0..g.len()).step_by(9) {
                let mut model = m.clone();
                model.weights[idx] += 1e-5;
                let y1 = model.outputs(&x);
                model.weights[idx] -= 2e-5;
                let y2 = model.outputs(&x);
                let val = (dot(y1, dy) - dot(y2, dy)) / 2e-5;
                assert!(
                    (g[idx] - val).abs() < 1e-8,
                    "{kind:?} {idx} {val} {}",
                    g[idx]
                );
            }
        }
    }
}
