use super::*;
use std::fmt::Write;

struct Probe {
    target: [f64; 2],
    required: [f64; 2],
    delivered: [f64; 2],
    max_drift_mm: f64,
    end_drift_mm: f64,
}

fn probe(seed: u64, arm: Arm, model: Option<&Model>) -> Probe {
    let (mut world, required) = World::stationary_target(arm, HW, seed, Task::Reach);
    assert!(world.frame().error_mm < 1e-9);
    assert_eq!(world.observe()[4..6], [0.0, 0.0]);
    let mut delivered = [0.0; 2];
    let mut max_drift_mm: f64 = 0.0;
    for tick in 0..HOLD_TICKS {
        let action = model.map_or_else(|| world.expert(), |policy| policy.action(world.observe()));
        world.step(action);
        if tick == 0 {
            delivered = world.motor;
        }
        max_drift_mm = max_drift_mm.max(world.frame().error_mm);
    }
    Probe {
        target: world.target,
        required,
        delivered,
        max_drift_mm,
        end_drift_mm: world.frame().error_mm,
    }
}

pub fn run(data: &Path) -> Result<()> {
    let out = data.join("equilibrium");
    fs::create_dir_all(&out)?;
    let selection: Value = serde_json::from_slice(&fs::read(data.join("selection.json"))?)?;
    let winner = selection["winner"]
        .as_str()
        .ok_or("Kein freigegebenes Modell")?;
    let mut raw = String::from("model_seed,world_seed,arm,method,model_hash,target_x_m,target_y_m,required_shoulder_nm,required_elbow_nm,delivered_shoulder_nm,delivered_elbow_nm,max_drift_mm,end_drift_mm\n");
    let mut summary = Vec::new();
    for model_seed in SEEDS {
        let dir = data.join(format!("seeds/{model_seed}"));
        let frozen = read_model(dir.join(format!("{}.json", stage(winner, "late"))))?;
        let tuned = read_model(dir.join("adapted-late.json"))?;
        for (arm, method, model) in [
            (Arm::A, "frozen", Some(&frozen)),
            (Arm::B, "frozen", Some(&frozen)),
            (Arm::B, "adapted", Some(&tuned)),
            (Arm::B, "analytic", None),
        ] {
            // The analytical controller is deterministic and has no training seed.
            if model.is_none() && model_seed != SEEDS[0] {
                continue;
            }
            let hash = model.map(Model::hash).unwrap_or_default();
            let seed_label = model.map(|_| model_seed.to_string()).unwrap_or_default();
            let mut signed = [0.0; 2];
            let mut absolute = [0.0; 2];
            let mut sum_end = 0.0;
            let mut left_radius = 0;
            let mut n = 0;
            for seed in 96_000..96_064 {
                let p = probe(seed, arm, model);
                for joint in 0..2 {
                    let residual = p.delivered[joint] - p.required[joint];
                    signed[joint] += residual;
                    absolute[joint] += residual.abs();
                }
                sum_end += p.end_drift_mm;
                left_radius += usize::from(p.max_drift_mm > 1000.0 * TOL_M);
                n += 1;
                writeln!(raw, "{seed_label},{seed},{arm:?},{method},{hash},{:.9},{:.9},{:.9},{:.9},{:.9},{:.9},{:.9},{:.9}",
                    p.target[0],p.target[1],p.required[0],p.required[1],p.delivered[0],p.delivered[1],p.max_drift_mm,p.end_drift_mm)?;
            }
            let mean = |v: f64| v / n as f64;
            summary.push(json!({"arm":arm,"method":method,"model_seed":model.map(|_|model_seed),"n":n,"model_hash":hash,
                "mean_signed_residual_nm":signed.map(mean),"mean_absolute_residual_nm":absolute.map(mean),
                "mean_end_drift_mm":mean(sum_end),"left_20mm_within_window":left_radius}));
        }
    }
    fs::write(out.join("episodes.csv"), raw)?;
    save(
        out.join("summary.json"),
        &json!({"schema":SCHEMA,"task":"Reach","world_seed_range_inclusive":[96000,96063],
        "condition":"Start exactly at target with zero true and sensed velocity. Evaluate policy normally for 15 closed-loop intervals. Different joint angles on A and B correspond to the same Cartesian point.",
        "seconds":HOLD_TICKS as f64 * DT,"residual":"First delivered minus gravity-support torque in Nm, shoulder then elbow. Dynamics are visible only to the diagnostic. Analytic control has no model seed.",
        "rows":summary}),
    )
}
