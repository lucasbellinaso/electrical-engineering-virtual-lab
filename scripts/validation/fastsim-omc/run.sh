#!/usr/bin/env bash
set -euo pipefail
root=$(git rev-parse --show-toplevel)
source_dir="$root/scripts/validation/fastsim-omc"
tmp_dir=$(mktemp -d)
trap 'rm -rf "$tmp_dir"' EXIT
cd "$root"
node "$source_dir/replay.mjs" "$tmp_dir" 2
python3 - "$tmp_dir" <<'PY'
import csv, pathlib, sys
p=pathlib.Path(sys.argv[1])
with (p/'fastsim.csv').open() as a, (p/'input.csv').open('w') as b:
 r=csv.reader(a); w=csv.writer(b,lineterminator='\n'); w.writerow(next(r)[:3]); w.writerows(row[:3] for row in r)
PY
cp "$source_dir/Replay.mo" "$source_dir/build.mos" "$tmp_dir/"
cd "$tmp_dir"
"${OMC:-omc}" build.mos
./Replay -csvInput=input.csv -s=dassl -maxStepSize=0.000002 -r=result.csv -noEventEmit
python3 "$source_dir/compare.py" "$tmp_dir"
