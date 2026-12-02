use werknull_core::{network_activity, run_episode, Arm, Hardware, Model, Task};

#[test]
fn inspected_response_matches_the_next_applied_command() {
    let model = Model::new(102);
    let hw = Hardware {
        encoder_bits: 7,
        delay_ms: 47,
        ..Hardware::default()
    };
    let replay = run_episode(&model, Arm::B, hw, 9166, Task::Impulse);
    let activity = network_activity(&model, Arm::B, hw, 9166, Task::Impulse, None);
    assert_eq!(activity.len(), replay.frames.len());
    for (response, next) in activity.iter().zip(replay.frames.iter().skip(1)) {
        assert_eq!(response.action[0] * 10.0, next.requested_nm[0]);
        assert_eq!(response.action[1] * 4.5, next.requested_nm[1]);
        assert!(response
            .first
            .iter()
            .chain(&response.second)
            .all(|v| (-1.0..=1.0).contains(v)));
    }
}
