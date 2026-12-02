#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
rustup target add --toolchain 1.97.1 wasm32-unknown-unknown
cargo build --locked --release -p werknull-core --target wasm32-unknown-unknown
cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/werknull_core.wasm" web/engine.wasm
