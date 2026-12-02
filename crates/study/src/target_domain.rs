use super::*;
use serde::Deserialize;
use std::fmt::Write;

const PLAN: &[u8] = include_bytes!("../../../web/data/target-domain/plan.json");

#[derive(Deserialize)]
struct Region {
    name: String,
    x: [f64; 2],
    y: [f64; 2],
}
impl Region {
    fn point(&self, seed: u64) -> [f64; 2] {
        let mut rng = Rng(seed ^ 0xf59164d7);
        [
            rng.between(self.x[0], self.x[1]),
            rng.between(self.y[0], self.y[1]),
        ]
    }
}
#[derive(Deserialize)]
struct Plan {
    model_seeds: Vec<u64>,
    world_seeds_inclusive: [u64; 2],
    tasks: Vec<Task>,
    target_boxes_m: Vec<Region>,
}

pub fn run(data: &Path) -> Result<()> {
    let plan: Plan = serde_json::from_slice(PLAN)?;
    let selection: Value = serde_json::from_slice(&fs::read(data.join("selection.json"))?)?;
    let winner = selection["winner"]
        .as_str()
        .ok_or("Kein freigegebenes Modell")?;
    let out = data.join("target-domain");
    fs::create_dir_all(&out)?;
    fs::write(out.join("plan.json"), PLAN)?;
    let mut raw = String::from("region,model_seed,arm,method,task,world_seed,target_x_m,target_y_m,success,end_error_mm,time_to_stable_s,saturation_fraction,work_j,model_hash\n");
    let mut rows = Vec::new();
    for &model_seed in &plan.model_seeds {
        let dir = data.join(format!("seeds/{model_seed}"));
        let frozen = read_model(dir.join(format!("{}.json", stage(winner, "late"))))?;
        let adapted = read_model(dir.join("adapted-late.json"))?;
        for (arm, method, model) in [
            (Arm::A, "frozen", Some(&frozen)),
            (Arm::B, "frozen", Some(&frozen)),
            (Arm::B, "adapted", Some(&adapted)),
            (Arm::A, "analytic", None),
            (Arm::B, "analytic", None),
        ] {
            if model.is_none() && model_seed != plan.model_seeds[0] {
                continue;
            }
            let controller = model.map_or(Controller::Analytic, Controller::Network);
            let hash = model.map(Model::hash).unwrap_or_default();
            let model_seed = model.map(|_| model_seed);
            let label = model_seed.map(|s| s.to_string()).unwrap_or_default();
            for region in &plan.target_boxes_m {
                for &task in &plan.tasks {
                    let mut successes = 0;
                    let mut error = 0.0;
                    let mut n = 0;
                    for seed in plan.world_seeds_inclusive[0]..=plan.world_seeds_inclusive[1] {
                        let [x, y] = region.point(seed);
                        let m = score_target(&controller, arm, HW, seed, task, Some([x, y]));
                        successes += u32::from(m.success);
                        error += m.end_error_mm;
                        n += 1;
                        writeln!(raw,"{},{label},{arm:?},{method},{task:?},{seed},{x:.9},{y:.9},{},{:.9},{},{:.9},{:.9},{hash}",
                            region.name,u8::from(m.success),m.end_error_mm,fmt(m.time_to_stable_s),m.saturation_fraction,m.work_j)?;
                    }
                    rows.push(json!({"region":region.name,"arm":arm,"method":method,"model_seed":model_seed,"task":task,"n":n,"successes":successes,"mean_end_error_mm":error/f64::from(n)}));
                }
            }
        }
    }
    fs::write(out.join("episodes.csv"), raw)?;
    save(
        out.join("summary.json"),
        &json!({"schema":"werknull.target-domain.v1","plan":"plan.json","episodes":"episodes.csv","rows":rows}),
    )
}
