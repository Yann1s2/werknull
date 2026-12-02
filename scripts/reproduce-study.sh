#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$#" -gt 1 ]; then
    echo "Usage: scripts/reproduce-study.sh [new-output-directory]" >&2
    exit 2
fi
out=${1:-$(mktemp -d "${TMPDIR:-/tmp}/werknull-study.XXXXXX")}
mkdir -p "$out"
out=$(cd "$out" && pwd -P)
reference=$(cd web/data && pwd -P)
case "$out/" in
    "$reference/"*) echo "Choose an output directory outside the frozen reference data." >&2; exit 2 ;;
esac
cargo test --locked --release -p werknull-core -p werknull-study
cargo build --locked --release -p werknull-study
runner=${CARGO_TARGET_DIR:-target}/release/werknull-study
"$runner" study "$out"
"$runner" chronicle "$out"
"$runner" diagnose "$out"
"$runner" interactions "$out"
"$runner" equilibrium "$out"
"$runner" target-domain "$out"
"$runner" history "$out/history"
"$runner" budget "$out/b-budget"
"$runner" bench "$out"
for relative in a.json b.json initial.json early.json late.json adapted.json fresh-b.json results.csv summary.json trajectory.jsonl hardware-pairs.csv hardware-sweep.csv interactions/episodes.csv equilibrium/episodes.csv equilibrium/summary.json target-domain/episodes.csv target-domain/summary.json impulse-response.csv learning/trainer-700.json history/episodes.csv b-budget/episodes.csv b-budget/checkpoints.json; do
    cmp "$out/$relative" "web/data/$relative" || {
        echo "Backend comparison differs for $relative. Inspect the raw numeric differences." >&2
        exit 1
    }
done
echo "Reproduced deterministic reference artifacts in $out"
