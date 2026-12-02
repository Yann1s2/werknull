use super::*;

pub fn run(data: &Path) -> Result<()> {
    let m = read_model(data.join("late.json"))?;
    let mut variants = vec![("baseline", 0.0, HW)];
    for v in [0., 0.5, 1., 2., 3., 4., 6., 10., 12.] {
        variants.push(("torque_nm", v, Hardware { torque_nm: v, ..HW }));
    }
    for v in [3, 4, 5, 6, 7, 8, 9, 10, 14, 16] {
        variants.push((
            "encoder_bits",
            v as f64,
            Hardware {
                encoder_bits: v,
                ..HW
            },
        ));
    }
    for v in [5, 10, 20, 40, 60, 80, 100, 120, 160, 200] {
        variants.push(("delay_ms", v as f64, Hardware { delay_ms: v, ..HW }));
    }
    for v in [0.0125, 0.025, 0.05, 0.1, 0.2, 0.4, 0.75, 1.0] {
        variants.push((
            "payload_kg",
            v,
            Hardware {
                payload_kg: v,
                ..HW
            },
        ));
    }
    let mut raw=String::from("factor,value,arm,world_seed,task,success,end_error_mm,saturation_fraction,work_j,time_to_stable_s\n");
    let mut table = Vec::new();
    for (factor, value, hw) in variants {
        for task in [Task::Reach, Task::Impulse] {
            let mut hits = 0;
            let mut end = 0.;
            let mut sat = 0.;
            for seed in 92_000..92_032 {
                let s = score(&Controller::Network(&m), Arm::A, hw, seed, task);
                hits += u32::from(s.success);
                end += s.end_error_mm;
                sat += s.saturation_fraction;
                raw.push_str(&format!(
                    "{factor},{value},A,{seed},{task:?},{},{:.9},{:.9},{:.9},{}\n",
                    u8::from(s.success),
                    s.end_error_mm,
                    s.saturation_fraction,
                    s.work_j,
                    fmt(s.time_to_stable_s)
                ));
            }
            table.push(json!({"factor":factor,"value":value,"task":task,"successes":hits,"n":32,"mean_end_error_mm":end/32.,"mean_saturation_fraction":sat/32.}));
        }
    }
    fs::write(data.join("hardware-sweep.csv"), raw)?;
    let worst: Replay = serde_json::from_slice(&fs::read(data.join("worst-b.json"))?)?;
    let baseline = score(&Controller::Analytic, Arm::B, HW, worst.seed, worst.task);
    let frame = worst.frames.last().ok_or("Missing final frame")?;
    let dx_mm = (frame.tip_m[0] - worst.target_m[0]) * 1000.;
    let dy_mm = (frame.tip_m[1] - worst.target_m[1]) * 1000.;
    let filtered = json!({"schema":SCHEMA,"model_seed":m.seed,"model_hash":m.hash(),"world_seeds":(92000..92032).collect::<Vec<_>>(),"test_arm":"A","otherwise_fixed":HW,
        "worst_b":{"seed":worst.seed,"task":worst.task,"time_s":frame.t_s,"delta_x_mm":dx_mm,"delta_y_mm":dy_mm,"frozen":worst.metrics,"analytic_same_case":baseline},
        "sweep":table});
    save(data.join("diagnostics.json"), &filtered)
}
