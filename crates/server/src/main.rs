mod http;
mod jobs;
mod rpc;

use std::{env, error::Error, path::PathBuf};

type Result<T> = std::result::Result<T, Box<dyn Error + Send + Sync>>;
fn main() -> Result<()> {
    let store = PathBuf::from(env::var_os("WERKNULL_STORE").unwrap_or_else(|| "var/jobs".into()));
    std::fs::create_dir_all(&store)?;
    match env::args().nth(1).as_deref() {
        Some("network-worker") => rpc::worker(&store),
        Some("worker") => jobs::work(&store),
        Some("serve") | None => http::serve(&store),
        Some("health") => http::health(),
        _ => Err("Erwartet: serve, worker oder health".into()),
    }
}
