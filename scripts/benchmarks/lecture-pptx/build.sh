#!/usr/bin/env bash
# Everything the trial needs and this repository does not have, at the versions that were measured. Nothing of it runs on install.
# bash build.sh <new folder>: writes libs (bundles), own, corpus, math, truth.json and own-truth.json there.
# Needs git, node, npm, patch, python3 with python-pptx, Pillow and lxml, and access to GitHub and npm.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); mkdir "$1"; out=$(cd "$1" && pwd); mkdir "$out/src" "$out/libs" "$out/corpus" "$out/math" "$out/npm" "$out/own"

clone() { # <folder> <address> <commit> [<paths>]
  git init -q "$1"; git -C "$1" remote add origin "$2"
  if [ $# -gt 3 ]; then git -C "$1" sparse-checkout set --no-cone "${@:4}"; fi
  git -C "$1" fetch -q --depth 1 --filter=blob:none origin "$3"; git -C "$1" checkout -q FETCH_HEAD
}
clone "$out/src/original" https://github.com/g21589/PPTX2HTML c8a96ebef4516e9d483c0bc54c61a3245c15aeb4
clone "$out/src/pptx-viewer" https://github.com/mdurbar/pptx-viewer 51f1cadc454c191f8e66adca373ca0a28c4af60d
clone "$out/corpus/poi" https://github.com/apache/poi 87d103989142fe4e2e818df992dec738a5c97ab0 /test-data/slideshow/
clone "$out/corpus/lo" https://github.com/LibreOffice/core f8b1a3e35f14f33bb4c5eb17fe332c112166de7e '/sd/qa/unit/data/**/*.pptx' '!/sd/qa/unit/data/ppt/' '/oox/qa/unit/data/**/*.pptx' '/sw/qa/**/*[mM]ath*.docx'
find "$out/corpus/lo" -iname '*math*.docx' -exec cp {} "$out/math/" \;

# The original is what the table of six libraries measures. The patched copy is only for the way to a lesson.
mkdir "$out/src/patched"; git -C "$out/src/original" archive HEAD | tar -x -C "$out/src/patched"; patch -s -p1 -d "$out/src/patched" < "$here/pptx2html.patch"
cp "$here/libs-package.json" "$out/npm/package.json"; cp "$here/libs-package-lock.json" "$out/npm/package-lock.json"; (cd "$out/npm" && npm ci --ignore-scripts --no-audit --no-fund --silent)
cp "$here"/entry/*.js "$here"/{convert,adapter,omml}.js "$out/npm/"; cp -r "$out/src/pptx-viewer/src" "$out/npm/node_modules/pptx-viewer-source"
bundle() { (cd "$out/npm" && npx esbuild "$1.js" --bundle --minify --format=esm --log-level=error "--alias:pptx2html=$2/src" "--outfile=$out/libs/$3.js"); }
for name in pptx2html pptxjs ppt-parser pptx-renderer pptx-to-html pptx-viewer; do bundle "$name" "$out/src/original" "$name"; done
bundle convert "$out/src/patched" lesson

python3 "$here/corpus.py" "$out/own"; python3 -I "$here/truth.py" "$out/corpus" > "$out/truth.json"; python3 -I "$here/truth.py" "$out/own" > "$out/own-truth.json"
for file in "$out"/libs/*.js; do printf '%s %s %s\n' "$(basename "$file")" "$(wc -c < "$file")" "$(gzip -9c "$file" | wc -c)"; done
