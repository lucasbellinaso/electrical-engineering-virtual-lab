#!/bin/sh
# Rebuild the pinned upstream source in a disposable directory and compare every shipped file.
set -eu
source_repo=${1:?Usage: scripts/check-wcc-provenance.sh /path/to/xcc-git-checkout}
source_repo=$(cd "$source_repo" && pwd)
project_root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
commit=465449dbfa2be73b8d9bd867f7c8b9af76d27438
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT HUP INT TERM
git -C "$source_repo" archive "$commit" | tar -x -C "$scratch"
make -C "$scratch" -j2 wcc-gen2
python3 - "$scratch" "$project_root" <<'PY'
import base64, json, pathlib, sys
src, repo = map(pathlib.Path, sys.argv[1:])
manifest=json.loads((src/'src/wcc/www/lib_list.json').read_text())
shipped=json.loads((repo/'assets/vendor/wcc/1/sysroot.json').read_text())
seen=set()
def check(files, prefix=''):
    for name, value in files.items():
        path=f'{prefix}/{name}' if prefix else name
        if isinstance(value, dict):
            check(value, path)
        elif path == 'usr/bin/cc':
            assert (src/value).read_bytes() == (repo/'assets/vendor/wcc/1/cc.wasm').read_bytes(), path
        else:
            key=path.removeprefix('usr/')
            assert base64.b64decode(shipped[key], validate=True) == (src/value).read_bytes(), path
            seen.add(key)
check(manifest)
assert seen == set(shipped), 'unexpected or missing sysroot files'
print('WCC compiler and every sysroot file reproduce exactly.')
PY
