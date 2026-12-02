use super::*;
use std::hint::black_box;
fn pcts(mut v: Vec<f64>) -> Value {
    v.sort_by(f64::total_cmp);
    let n = v.len();
    json!({"p50":v[(n-1)/2],"p95":v[(n*95).div_ceil(100)-1],"samples":n})
}
// Comparison implementation evaluates exactly the same affine/tanh operations
// and weights but allocates activations per layer, as in a dynamic tensor graph.
fn heap_forward(m: &Model, x: [f64; OBS]) -> [f64; 2] {
    let mut input = x.to_vec();
    let mut offset = 0;
    for (n, act) in [(24, true), (24, true), (3, false)] {
        let stride = input.len() + 1;
        let mut output = Vec::with_capacity(n);
        for j in 0..n {
            let w = &m.weights[offset + j * stride..offset + (j + 1) * stride];
            let mut s = w[stride - 1];
            for (v, g) in input.iter().zip(w) {
                s += v * g;
            }
            output.push(if act { s.tanh() } else { s });
        }
        offset += n * stride;
        input = output;
    }
    [input[0].tanh(), input[1].tanh()]
}
pub fn run(data: &Path) -> Result<()> {
    let m = read_model(data.join("late.json"))?;
    let base = World::new(Arm::A, HW, 90013, Task::Reach).observe();
    assert_eq!(m.action(base), heap_forward(&m, base));
    let mut w = World::new(Arm::A, HW, 888, Task::Reach);
    let mut sim = Vec::new();
    for i in 0..12 {
        let t = Instant::now();
        for j in 0..30000 {
            if j % HORIZON == 0 {
                w = World::new(Arm::A, HW, 1000000 + (i * 30000 + j) as u64, Task::Reach);
            }
            black_box(w.step(black_box([0.11, 0.09])));
        }
        sim.push(30000. / t.elapsed().as_secs_f64());
    }
    let mut times = Vec::new();
    let mut unopt = Vec::new();
    let mut batched = Vec::new();
    let mut tr = Trainer::new(350, Arm::A);
    let mut updates = Vec::new();
    let mut tele_bytes = Vec::new();
    let xs: Vec<_> = (0..32)
        .map(|i| World::new(Arm::A, HW, 300 + i, Task::Impulse).observe())
        .collect();
    for _ in 0..32 {
        let t = Instant::now();
        for _ in 0..512 {
            black_box(heap_forward(&m, black_box(base)));
        }
        unopt.push(t.elapsed().as_secs_f64() * 1e6 / 512.);
        let t = Instant::now();
        for _ in 0..512 {
            black_box(m.action(black_box(base)));
        }
        times.push(t.elapsed().as_secs_f64() * 1e6 / 512.);
        let t = Instant::now();
        for _ in 0..16 {
            for x in &xs {
                black_box(m.action(black_box(*x)));
            }
        }
        batched.push(t.elapsed().as_secs_f64() * 1e6 / 16.);
        let t = Instant::now();
        let up = tr.update();
        updates.push(t.elapsed().as_secs_f64() * 1e3);
        tele_bytes.extend(
            up.frames
                .iter()
                .map(|f| serde_json::to_vec(f).unwrap().len() as f64),
        );
    }
    let tr_ms: f64 = updates.iter().sum();
    let report = json!({"hardware":"Apple M2 MacBook Air, 8-core CPU, 16 GB unified memory","rust":"1.97.1","build":"cargo --release, opt-level=3","backend":"Rust scalar f64 CPU; one OS thread; two rollout worlds advanced serially","time_source":"std::time::Instant","simulation_env_steps_per_s":pcts(sim),"physics_substeps_per_env_step":SUBSTEPS,"policy_batch1_us_reference_heap":pcts(unopt),"policy_batch1_us_stack":pcts(times),"policy_batch32_us_sequential_loop":pcts(batched),"ppo_update_wall_ms_300_env_steps_12_adam_steps":pcts(updates),"training_env_steps_per_s_including_optimizer":32.*300.*1000./tr_ms,"adam_steps_per_s_including_rollouts":32.*12.*1000./tr_ms,"json_frame_bytes":pcts(tele_bytes),"sampled_telemetry_hz":10,"concurrent_world_threads":1,"rollout_worlds_per_update":2,"batch32_note":"32 independent scalar inferences in one timed contiguous observation loop; no accelerator."});
    save(data.join("benchmark.json"), &report)?;
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}
