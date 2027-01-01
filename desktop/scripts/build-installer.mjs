// The Windows installer of EEVL Desktop (D6): eevl-desktop-setup-<version>.exe, built with NSIS (makensis, on Windows or
// Linux) from the signed installer folder for win32-x64 (split-release.mjs). The folder is checked first, whole, with
// the trusted keys given: only a release those keys signed goes into the .exe. What the .exe does when run is in
// desktop/installer/eevl-desktop.nsi (the release's own installer checks it again, with the computer's trusted keys).
// Usage: node desktop/scripts/build-installer.mjs --from <win32-x64 folder> --trust <folder of public keys> --out <file.exe> [--fast]
// --fast: zlib instead of solid LZMA (the tests; a release uses LZMA, smaller and slower to build).
import {execFileSync} from 'node:child_process';
import {mkdir, stat} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadTrust, openRelease} from '../src/store.mjs';

const desktop = resolve(fileURLToPath(new URL('../', import.meta.url)));
const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const [from, trustDir, out] = [option('--from'), option('--trust'), option('--out')];
if (!from || !trustDir || !out || !out.endsWith('.exe')) { console.error('usage: build-installer.mjs --from <win32-x64 folder> --trust <folder> --out <file.exe>'); process.exit(2); }
const release = await openRelease(from, {trust: await loadTrust([resolve(trustDir)]), whole: true});
if (!await stat(resolve(from, 'packages/runtime-win32-x64/eevl-desktop.exe')).then(() => true, () => false)) { console.error('the folder has no runtime for win32-x64'); process.exit(1); }
await mkdir(dirname(resolve(out)), {recursive: true});
// NSIS reads the defines as text of its script: refuse anything that could end a string or start a command.
const safe = v => { if (/["$`\r\n;]/.test(v)) throw Error(`unsupported character in ${v}`); return v; };
execFileSync('makensis', ['-V2', '-WX', ...(args.includes('--fast') ? ['-DFAST'] : []), `-DRELEASE=${safe(release.root)}`, `-DVERSION=${safe(release.index.version)}`, `-DOUTFILE=${safe(resolve(out))}`,
  resolve(desktop, 'installer/eevl-desktop.nsi')], {stdio: 'inherit'});
console.log(`Installer of ${release.index.version} (signed by ${release.keyId}): ${resolve(out)} (${((await stat(resolve(out))).size / 1048576).toFixed(1)} MiB)`);
