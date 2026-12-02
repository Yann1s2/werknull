#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
cargo test --locked --workspace
cargo build --locked --release -p werknull-study
trial_dir=$(mktemp -d)
trap 'rm -rf "$trial_dir"' EXIT
seed=$(python3 -c 'import json; print(json.load(open("web/data/manifest.json"))["demo_seed"])')
for arm in A B; do
  target/release/werknull-study replay web/data/late.json "$arm" "$seed" Reach "$trial_dir/$arm.json"
done
python3 - "$trial_dir" <<'PY'
import hashlib,json,pathlib,sys
root=pathlib.Path('web/data')
paper=json.loads((root/'manifest.json').read_text())
for name in ('A','B'):
    archived=json.loads((root/(name.lower()+'.json')).read_text())
    made=json.loads((pathlib.Path(sys.argv[1])/(name+'.json')).read_text())
    assert archived['model_hash']==made['model_hash']==paper['model_hash']
    assert made['optimizer_steps']==archived['optimizer_steps']==paper['optimizer_steps']
    assert len(made['frames'])==len(archived['frames'])==151
    assert made['metrics']['success']==archived['metrics']['success']
    delta=max(abs(x-y) for a,b in zip(made['frames'],archived['frames']) for x,y in zip(a['tip_m'],b['tip_m']))
    assert delta<=1e-8,delta
    print(f"Arm {name}: 151 Frames, gleicher Hash, maximale Abweichung {delta:.3g} m.")
PY
