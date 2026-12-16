#!/usr/bin/env bash
set -euo pipefail
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
omc=$(command -v "${OMC:-omc}") || { printf 'OpenModelica (omc) indisponível. Configure OMC.\n' >&2; exit 1; }
omc=$(realpath -- "$omc")
tmp_dir=$(mktemp -d)
trap 'rm -rf "$tmp_dir"' EXIT
cp "$source_dir/BuckOpenModelica.mo" "$source_dir/build-openmodelica.mos" "$source_dir/shared-pwm.py" "$tmp_dir/"
cd "$tmp_dir"
"$omc" build-openmodelica.mos
./BuckOpenModelica -s=dassl -maxStepSize=2e-6 -noEventEmit -r=omc-2us.csv
./BuckOpenModelica -s=dassl -maxStepSize=1e-6 -noEventEmit -r=omc-1us.csv
node "$source_dir/run.mjs" fastsim-2us.json 2e-6
node "$source_dir/run.mjs" fastsim-1us.json 1e-6
python3 "$source_dir/compare-openmodelica.py" omc-2us.csv omc-1us.csv fastsim-2us.json fastsim-1us.json

python3 shared-pwm.py
"$omc" build-shared.mos
./BuckSharedPWM -s=dassl -maxStepSize=1e-6 -noEventEmit -r=shared.csv
python3 "$source_dir/plot-shared.py"
if [[ -n "${BUCK_OUTPUT_DIR:-}" ]]; then
  mkdir -p "$BUCK_OUTPUT_DIR"
  cp -r comparison "$BUCK_OUTPUT_DIR/"
fi
