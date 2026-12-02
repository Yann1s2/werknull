use werknull_core::*;

#[test]
fn encoder_and_latency_have_physical_limits() {
    let mut fast = World::new(Arm::A, Hardware::default(), 345, Task::Reach);
    let mut delayed = World::new(
        Arm::A,
        Hardware {
            delay_ms: 40,
            ..Hardware::default()
        },
        345,
        Task::Reach,
    );
    let mut coarse = World::new(
        Arm::A,
        Hardware {
            encoder_bits: 2,
            ..Hardware::default()
        },
        345,
        Task::Reach,
    );
    let initial = fast.sense(0);
    let mut fast_readings = vec![initial];
    for i in 0..15 {
        fast.step([-0.1, 0.2]);
        delayed.step([-0.1, 0.2]);
        coarse.step([-0.1, 0.2]);
        fast_readings.push(fast.sense(0));
        assert_eq!(
            delayed.sense(0),
            fast_readings[(i + 1usize).saturating_sub(2)]
        );
        assert_eq!(fast.q, coarse.q);
        assert_eq!(fast.q, delayed.q);
        for q in coarse.sense(0) {
            assert!(
                (q / std::f64::consts::FRAC_PI_2 - (q / std::f64::consts::FRAC_PI_2).round()).abs()
                    < 1e-10
            );
        }
    }
}
#[test]
fn limits_mass_and_gravity_change_acceleration() {
    let hw = Hardware::default();
    let mut normal = World::new(Arm::A, hw, 77, Task::Reach);
    let mut loaded = World::new(
        Arm::A,
        Hardware {
            payload_kg: 1.,
            ..hw
        },
        77,
        Task::Reach,
    );
    let mut unpowered = World::new(
        Arm::A,
        Hardware {
            torque_nm: 0.,
            ..hw
        },
        77,
        Task::Reach,
    );
    let initial = normal.q;
    for w in [&mut normal, &mut loaded, &mut unpowered] {
        w.step([1., 1.]);
    }
    assert_eq!(normal.motor, [8., 3.6]);
    assert_eq!(unpowered.motor, [0., 0.]);
    assert_eq!(normal.sat, 2);
    assert_ne!(initial, unpowered.q);
    assert_ne!(normal.q, loaded.q);
    assert!(normal.dq[0] > loaded.dq[0]);
}
#[test]
fn changing_origin_is_metadata_only() {
    let hw = |origin: &str| {
        serde_json::from_value::<Hardware>(serde_json::json!({"torque_nm":8.,"encoder_bits":12,"delay_ms":0,"payload_kg":0.,"origin":origin})).unwrap()
    };
    let m = Model::new(3);
    let a = run_episode(&m, Arm::A, hw("Japan"), 90001, Task::Reach);
    let b = run_episode(&m, Arm::A, hw("Deutschland"), 90001, Task::Reach);
    assert_eq!(
        serde_json::to_vec(&a).unwrap(),
        serde_json::to_vec(&b).unwrap()
    );
}
#[test]
fn frozen_replay_is_reproducible_and_consistent() {
    let m = Model::new(89);
    let hash = m.hash();
    let count = m.optimizer_steps;
    let a = run_episode(&m, Arm::A, Hardware::default(), 81000, Task::Reach);
    let b = run_episode(&m, Arm::B, Hardware::default(), 81000, Task::Reach);
    let again = run_episode(&m, Arm::A, Hardware::default(), 81000, Task::Reach);
    assert_eq!(a.model_hash, b.model_hash);
    assert_eq!(m.hash(), hash);
    assert_eq!(m.optimizer_steps, count);
    assert_eq!(a.target_m, b.target_m);
    assert_eq!(a.frames[0].q_rad, b.frames[0].q_rad);
    assert_ne!(a.frames[0].tip_m, b.frames[0].tip_m);
    for f in &a.frames {
        assert_eq!(fk(f.q_rad, a.link_m), f.tip_m);
    }
    assert_eq!(
        serde_json::to_vec(&a).unwrap(),
        serde_json::to_vec(&again).unwrap()
    );
}
#[test]
fn impulse_is_a_finite_disturbance_with_delayed_success_window() {
    let mut a = World::new(Arm::A, Hardware::default(), 491, Task::Reach);
    let mut b = World::new(Arm::A, Hardware::default(), 491, Task::Impulse);
    for _ in 0..60 {
        a.step(a.expert());
        b.step(b.expert());
        assert_eq!(a.q, b.q);
    }
    assert_eq!(b.hold, 0);
    a.step(a.expert());
    b.step(b.expert());
    assert_ne!(a.q, b.q);
    for _ in 61..HORIZON {
        b.step(b.expert());
    }
    assert!(metrics(&b).success);
    assert!(metrics(&b).time_to_stable_s.unwrap() >= 1.6);
}
#[test]
fn checkpoint_restores_optimizer_rng_and_rollouts_at_update_boundary() {
    let mut t = Trainer::new(8, Arm::B);
    let first = t.model().hash();
    let u = t.demonstrate();
    assert!(u.grad_norm > 0. && u.grad_norm.is_finite());
    assert_ne!(first, t.model().hash());
    let saved = serde_json::to_vec(&t).unwrap();
    let mut loaded: Trainer = serde_json::from_slice(&saved).unwrap();
    let mut seen = Vec::new();
    let a = t.update_observed(|f, _, _, _| seen.push(f.tick));
    let b = loaded.update();
    assert_eq!(seen, (0..=HORIZON).collect::<Vec<_>>());
    assert_eq!(a.env_steps, b.env_steps);
    assert_eq!(a.grad_norm.to_bits(), b.grad_norm.to_bits());
    assert_eq!(t.model().hash(), loaded.model().hash());
    assert_eq!(
        serde_json::to_vec(&a).unwrap(),
        serde_json::to_vec(&b).unwrap()
    );
    assert_eq!(
        serde_json::to_vec(&t).unwrap(),
        serde_json::to_vec(&loaded).unwrap()
    );
}
#[test]
fn analytic_reference_reaches_all_fixed_validation_targets() {
    for arm in [Arm::A, Arm::B] {
        for t in [Task::Reach, Task::Impulse] {
            for seed in 60000..60016 {
                let result = score(&Controller::Analytic, arm, Hardware::default(), seed, t);
                assert!(result.success, "{arm:?} {t:?} {seed} {result:?}");
            }
        }
    }
}
#[test]
fn automatic_gradient_agrees_with_central_differences() {
    let model = Model::new(11);
    let input = World::new(Arm::A, Hardware::default(), 83, Task::Impulse).observe();
    let tape = model.forward(input);
    let mut grad = vec![0.; model.weights.len()];
    let weights = [0.7, -0.4, 0.2];
    model.backward(&tape, weights, &mut grad);
    for idx in (0..model.weights.len()).step_by(17) {
        let mut m = model.clone();
        m.weights[idx] += 1e-5;
        let plus = m.forward(input).y;
        m.weights[idx] -= 2e-5;
        let minus = m.forward(input).y;
        let numeric = (0..3)
            .map(|j| weights[j] * (plus[j] - minus[j]) / 2e-5)
            .sum::<f64>();
        assert!((grad[idx] - numeric).abs() < 1e-8);
    }
}

#[test]
fn success_requires_a_continuous_slow_terminal_hold() {
    let mut world = World::new(Arm::A, Hardware::default(), 304, Task::Reach);
    world.target = world.frame().tip_m;
    for _ in 0..HOLD_TICKS - 1 {
        world.step(world.expert());
    }
    assert!(!metrics(&world).success);
    world.step(world.expert());
    assert!(metrics(&world).success);
    for _ in 0..8 {
        world.step([1., -1.]);
    }
    assert!(!metrics(&world).success);
    assert_eq!(metrics(&world).time_to_stable_s, None);
}
