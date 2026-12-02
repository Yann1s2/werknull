use super::*;
use std::fmt::Write;
const PLAN: &[u8] = include_bytes!("../../../web/data/interactions/plan.json");
pub fn run(data: &Path) -> Result<()> {
    let d = data.join("interactions");
    fs::create_dir_all(&d)?;
    fs::write(d.join("plan.json"), PLAN)?;
    let model = read_model(data.join("late.json"))?;
    let mut records=String::from("grid,encoder_bits,delay_ms,torque_nm,payload_kg,world_seed,task,success,end_error_mm,time_to_stable_s,saturation_fraction,work_j\n");
    let mut cells = Vec::new();
    let mut variants = Vec::new();
    for bits in [8, 9, 10, 12] {
        for delay in [0, 20, 40, 60, 80, 100] {
            variants.push((
                "encoder",
                Hardware {
                    encoder_bits: bits,
                    delay_ms: delay,
                    ..HW
                },
            ));
        }
    }
    for motor in [1., 1.5, 2., 4., 8.] {
        for load in [0., 0.0125, 0.025, 0.05] {
            variants.push((
                "load",
                Hardware {
                    torque_nm: motor,
                    payload_kg: load,
                    ..HW
                },
            ));
        }
    }
    for (grid, hw) in variants {
        for task in [Task::Reach, Task::Impulse] {
            let mut wins = 0;
            let mut error = 0.;
            for seed in 94000..94032 {
                let s = score(&Controller::Network(&model), Arm::A, hw, seed, task);
                wins += usize::from(s.success);
                error += s.end_error_mm;
                writeln!(
                    records,
                    "{grid},{},{},{},{},{seed},{task:?},{},{:.9},{},{:.9},{:.9}",
                    hw.encoder_bits,
                    hw.delay_ms,
                    hw.torque_nm,
                    hw.payload_kg,
                    u8::from(s.success),
                    s.end_error_mm,
                    fmt(s.time_to_stable_s),
                    s.saturation_fraction,
                    s.work_j
                )?;
            }
            cells.push(json!({"grid":grid,"hardware":hw,"task":task,"n":32,"successes":wins,"mean_end_error_mm":error/32.}));
        }
    }
    fs::write(d.join("episodes.csv"), records)?;
    save(
        d.join("summary.json"),
        &json!({"schema":"werknull.factorial.v1","model_hash":model.hash(),"arm":"A","cells":cells}),
    )?;
    impulse_response(data)
}
fn impulse_response(data: &Path) -> Result<()> {
    let mut raw=String::from("model_seed,mode,arm,world_seed,stable_before_impulse,peak_error_during_and_300ms_after_mm,first_post_impulse_hold_s_after_end,passed_final_hold\n");
    let mut summary = Vec::new();
    for model_seed in SEEDS {
        for (mode, file, arm) in [
            ("trained", "bc-ppo-bc", Arm::A),
            ("zero-shot", "bc-ppo-bc", Arm::B),
            ("adapted", "adapted-late", Arm::B),
            ("fresh-b", "fresh-b-late", Arm::B),
        ] {
            let model = read_model(data.join(format!("seeds/{model_seed}/{file}.json")))?;
            let mut pre = 0;
            let mut conjunction = 0;
            let mut max_errors = Vec::new();
            for seed in TEST..TEST + N_TEST {
                let r = run_episode(&model, arm, HW, seed, Task::Impulse);
                let stable =
                    |f: &Frame| f.error_mm <= TOL_M * 1000. && f.speed_m_s <= MAX_SPEED_M_S;
                let stable_before = r.frames[46..=60].iter().all(stable);
                let peak = r.frames[60..=80]
                    .iter()
                    .map(|f| f.error_mm)
                    .fold(0., f64::max);
                let after = r.frames[66..]
                    .windows(HOLD_TICKS as usize)
                    .find(|window| window.iter().all(stable))
                    .map(|w| w.last().unwrap().t_s - 1.3);
                max_errors.push(peak);
                pre += u32::from(stable_before);
                conjunction += u32::from(stable_before && r.metrics.success);
                writeln!(
                    raw,
                    "{model_seed},{mode},{arm:?},{seed},{},{peak:.9},{},{}",
                    u8::from(stable_before),
                    fmt(after),
                    u8::from(r.metrics.success)
                )?;
            }
            max_errors.sort_by(f64::total_cmp);
            summary.push(json!({"model_seed":model_seed,"mode":mode,"arm":arm,"stable_before_n":pre,"stable_before_and_final_n":conjunction,"n":N_TEST,"median_peak_error_mm":(max_errors[15]+max_errors[16])/2.}));
        }
    }
    fs::write(data.join("impulse-response.csv"), raw)?;
    save(
        data.join("impulse-response.json"),
        &json!({"schema":"werknull.impulse-diagnosis.v1","analysis":"Secondary descriptive reanalysis of the primary test replay, no retraining. Pre-stability requires all 15 observed control endpoints ending at 1.20 s inside distance and speed thresholds. Recovery is the first complete eligible 15-tick window strictly after impulse end. Peak error is max(1.20..1.60 s).","results":summary}),
    )
}
