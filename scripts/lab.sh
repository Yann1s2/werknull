#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
cargo build --locked --release -p werknull-server
target/release/werknull-server worker &
worker_pid=$!
target/release/werknull-server serve &
server_pid=$!
cleanup(){ kill "$server_pid" "$worker_pid" 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 0' INT TERM
wait "$server_pid"
