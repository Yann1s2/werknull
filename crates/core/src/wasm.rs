// Serialized requests cross a strictly synchronous, single-threaded Wasm ABI.
// JS copies the result before the next call. Both buffers stay owned by Rust.
use super::*;
use serde::Deserialize;
use std::cell::RefCell;
thread_local! {
    static INPUT:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};
    static OUTPUT:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};
}
#[derive(Deserialize)]
struct Request {
    model: Model,
    arm: Arm,
    hardware: Hardware,
    seed: u64,
    task: Task,
    target: Option<[f64; 2]>,
    #[serde(default)]
    compact: bool,
    #[serde(default)]
    inspect: bool,
}
#[no_mangle]
pub extern "C" fn wk_input(len: usize) -> *mut u8 {
    if len > 1_000_000 {
        return std::ptr::null_mut();
    }
    INPUT.with(|v| {
        let mut b = v.borrow_mut();
        b.resize(len, 0);
        b.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn wk_evaluate() -> *const u8 {
    let result = INPUT.with(|b| -> Result<Vec<u8>, String> {
        let req: Request =
            serde_json::from_slice(&b.borrow()).map_err(|_| "Versuchskonfiguration unlesbar")?;
        if !req.model.valid() || !req.hardware.valid() {
            return Err("Modellvertrag oder Hardwareparameter ungültig".into());
        }
        if req
            .target
            .is_some_and(|[x, y]| !(0.23..=0.39).contains(&x) || !(0.14..=0.28).contains(&y))
        {
            return Err("Ziel ausserhalb des vereinbarten Arbeitsraums".into());
        }
        if req.inspect {
            return serde_json::to_vec(&network_activity(
                &req.model,
                req.arm,
                req.hardware,
                req.seed,
                req.task,
                req.target,
            ))
            .map_err(|e| e.to_string());
        }
        if req.compact && req.target.is_none() {
            return serde_json::to_vec(&score(
                &Controller::Network(&req.model),
                req.arm,
                req.hardware,
                req.seed,
                req.task,
            ))
            .map_err(|e| e.to_string());
        }
        let r = run_episode_target(
            &req.model,
            req.arm,
            req.hardware,
            req.seed,
            req.task,
            req.target,
        );
        if req.compact {
            serde_json::to_vec(&r.metrics)
        } else {
            serde_json::to_vec(&r)
        }
        .map_err(|e| e.to_string())
    });
    OUTPUT.with(|b| {
        let mut out = b.borrow_mut();
        *out = result
            .unwrap_or_else(|msg| serde_json::to_vec(&serde_json::json!({"error":msg})).unwrap());
        out.as_ptr()
    })
}
#[no_mangle]
pub extern "C" fn wk_output_len() -> usize {
    OUTPUT.with(|b| b.borrow().len())
}
