use super::*;

pub fn run(dir: &Path) -> Result<()> {
    let released = read_model(dir.join("late.json"))?;
    let mut trainer = Trainer::new(released.seed, Arm::A);
    let mut stages = Vec::new();
    let mut curve = Vec::new();
    let mut training_s = 0.;
    let mut gradient_integrity = true;
    let stages_at = [1, 24, 100, 120, 350, 700];
    for iteration in 1..=A_BC {
        let keep = stages_at.contains(&iteration);
        let rollin_hash = keep.then(|| trainer.model_ref().hash());
        let start = Instant::now();
        let update = trainer.demonstrate();
        training_s += start.elapsed().as_secs_f64();
        gradient_integrity &= update.grad_norm.is_finite() && update.loss.is_finite();
        if keep || iteration % 25 == 0 {
            let (successes, error) = validation(trainer.model_ref(), Arm::A);
            curve.push(json!({"iteration":iteration,"env_steps":update.env_steps,"successes":successes,"n":2*N_VAL,"mean_end_error_mm":error,"training_s":training_s}));
            if keep {
                if iteration == 100 || iteration == A_BC {
                    save(
                        dir.join(format!("learning/trainer-{iteration}.json")),
                        &trainer,
                    )?;
                }
                let weights = format!("learning/checkpoint-{iteration}.json");
                let evaluation = format!("learning/evaluation-{iteration}.json");
                save(dir.join(&weights), trainer.model_ref())?;
                save(
                    dir.join(&evaluation),
                    &run_episode(trainer.model_ref(), Arm::A, HW, VAL, Task::Reach),
                )?;
                stages.push(json!({
                    "iteration":iteration,"env_steps":update.env_steps,"demo_steps":trainer.demo_steps,"optimizer_steps":update.optimizer_steps,
                    "grad_norm":update.grad_norm,"loss":update.loss,"validation_successes":successes,"validation_n":2*N_VAL,
                    "validation_mean_end_error_mm":error,"arm":update.arm,"task":update.task,"world_seed":update.world_seed,"target_m":update.target_m,
                    "link_m":update.arm.body().length,"frames":update.frames,"method":"BC","phase":"Demonstrationen",
                    "rollin_model_hash":rollin_hash,"model_hash":trainer.model_ref().hash(),"checkpoint_file":weights,"evaluation_file":evaluation,
                    "validation_world_seed":VAL,"training_s":training_s,"timebase_s":DT
                }));
            }
        }
    }
    if !gradient_integrity
        || trainer.model_ref().hash() != released.hash()
        || released.optimizer_steps != trainer.adam_step
    {
        return Err("Training chronicle differs from released checkpoint".into());
    }
    save(
        dir.join("learning.json"),
        &json!({
            "schema":"werknull.learning.v1","model_seed":released.seed,"model_hash":released.hash(),"winner":"bc","stages":stages,"curve":curve,
            "validation_world_seeds":(VAL..VAL+N_VAL).collect::<Vec<_>>(),"validation_tasks":[Task::Reach,Task::Impulse],
            "collection":"Echte Rollout-Sammlung mit analytischen Demonstrationen, Störung der Stellbefehle und anteiliger aktueller Policy. Frames stammen aus der Sammlung vor dem jeweiligen Gradientenupdate.",
            "evaluation":"Separate eingefrorene neuronale Ausführung nach dem Update, identische Zielwelt je Stufe.",
            "runtime":"Einzelner CPU-Thread auf Apple M2. training_s summiert Datensammlung, Differentiation, Adam und Frameaufbereitung. Messung schliesst Validierung und Dateien aus.",
            "training_s":training_s,"finite_gradients_all":gradient_integrity
        }),
    )?;
    println!(
        "Chronicle matches {} at {} optimizer updates",
        released.hash(),
        trainer.adam_step
    );
    Ok(())
}
