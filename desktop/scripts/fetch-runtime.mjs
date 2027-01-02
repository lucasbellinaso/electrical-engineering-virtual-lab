// The Electron runtime of another platform (D6), to build its release on this machine: the official zip of the pinned
// version (desktop/package-lock.json), checked against the SHA-256 that the pinned electron package itself carries
// (node_modules/electron/checksums.json), never a checksum downloaded with the zip. Unpacked into an empty folder.
// Usage: node desktop/scripts/fetch-runtime.mjs <os>-<arch> --out <folder>     (e.g. win32-x64)
// Then: build-release.mjs ... --runtime-dist win32-x64=<folder>
import {createRequire} from 'node:module';
import {mkdir, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const desktop = resolve(fileURLToPath(new URL('../', import.meta.url)));
const require = createRequire(resolve(desktop, 'package.json'));
const [target] = process.argv.slice(2);
const i = process.argv.indexOf('--out');
const out = i > 0 ? resolve(process.argv[i + 1]) : null;
const m = /^(win32|linux|darwin)-(x64|arm64)$/.exec(target ?? '');
if (!m || !out) { console.error('usage: fetch-runtime.mjs <win32|linux|darwin>-<x64|arm64> --out <empty folder>'); process.exit(2); }
await mkdir(out, {recursive: true});
if ((await readdir(out)).length) { console.error(`${out} is not empty`); process.exit(1); }

const {version} = require('electron/package.json');
const checksums = require('electron/checksums.json');
const name = `electron-v${version}-${target}.zip`;
if (!checksums[name]) { console.error(`the pinned electron package has no checksum for ${name}`); process.exit(1); }
const {downloadArtifact} = require('@electron/get');
// With `checksums`, @electron/get refuses a zip whose SHA-256 differs from the pinned one.
const zip = await downloadArtifact({version, artifactName: 'electron', platform: m[1], arch: m[2], checksums});
const {extract} = require('@electron-internal/extract-zip');
await extract(zip, {dir: out});
console.log(`Electron ${version} for ${target} (SHA-256 ${checksums[name]}) in ${out}`);
