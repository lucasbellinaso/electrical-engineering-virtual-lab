// EEVL Desktop D4: files given by the system, permissions of local and online pages, and windows left outside every
// screen (desktop/src/host-rules.mjs). The runtime itself is checked by desktop/scripts/check-d4.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {appendFile, chmod, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {FILE_TYPES, MAX_LAUNCH_BYTES, allowFileSystemCheck, allowPermission, documentApp, launchFiles, readLaunchFile, rescueBounds} from '../desktop/src/host-rules.mjs';

const abs = process.platform === 'win32' ? 'C:\\Users\\a\\' : '/home/a/';

test('files of the command line: a known format, absolute or relative to the folder of the start; flags and other files ignored', () => {
  assert.deepEqual(launchFiles([`${abs}aula.evlm`, `${abs}lib.EVLIB`, '--eevl-app=fast-sim', `${abs}notes.txt`, `${abs}x.evlm.exe`, '-psn_0_1']),
    [{path: `${abs}aula.evlm`, app: 'fast-sim'}, {path: `${abs}lib.EVLIB`, app: 'fast-sim'}]);
  assert.deepEqual(launchFiles(['relative.evlm']), [], 'no folder to resolve against: left out');
  const cwd = join(abs, 'my models'), other = join(abs, 'other place');
  assert.deepEqual(launchFiles(['aula 1.evlm', join('sub', 'b.evlib'), join('..', 'c.evlm')], cwd),
    [{path: join(cwd, 'aula 1.evlm'), app: 'fast-sim'}, {path: join(cwd, 'sub', 'b.evlib'), app: 'fast-sim'}, {path: join(abs, 'c.evlm'), app: 'fast-sim'}]);
  assert.deepEqual(launchFiles(['aula.evlm'], other), [{path: join(other, 'aula.evlm'), app: 'fast-sim'}], 'each start with its own folder');
  assert.deepEqual(launchFiles(['aula.evlm'], 'not/absolute'), []);
  assert.deepEqual(Object.keys(FILE_TYPES).sort(), ['.evlib', '.evlm'], 'only the formats FastSim already opens');
});

test('reading a file given by the system: limit on what is read, one answer per file, never blocked', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'eevl-launch-'));
  try {
    const ok = join(dir, 'a b.evlm');
    await writeFile(ok, 'evlm 1\nçã');
    assert.deepEqual(await readLaunchFile(ok), {name: 'a b.evlm', size: 11, text: 'evlm 1\nçã'});
    assert.deepEqual(await readLaunchFile(join(dir, 'missing.evlm')), {name: 'missing.evlm', error: 'missing'});
    await mkdir(join(dir, 'folder.evlm'));
    assert.equal((await readLaunchFile(join(dir, 'folder.evlm'))).error, 'missing');
    const big = join(dir, 'big.evlm');
    await writeFile(big, Buffer.alloc(101));
    assert.deepEqual(await readLaunchFile(big, {limit: 100}), {name: 'big.evlm', size: 101, error: 'too-big'});
    assert.equal((await readLaunchFile(big, {limit: 101})).size, 101, 'exactly the limit is accepted');
    // Changed between the size check and the read: what is read counts.
    const growing = join(dir, 'growing.evlm');
    await writeFile(growing, Buffer.alloc(50));
    assert.equal((await readLaunchFile(growing, {limit: 100, afterStat: () => appendFile(growing, Buffer.alloc(80))})).error, 'too-big');
    if (process.platform !== 'win32') {
      if (process.getuid?.() !== 0) {
        const locked = join(dir, 'locked.evlm');
        await writeFile(locked, 'x'); await chmod(locked, 0o000);
        assert.deepEqual(await readLaunchFile(locked), {name: 'locked.evlm', error: 'denied'});
      }
      // A pipe with a model's name does not block the runtime.
      if (spawnSync('mkfifo', [join(dir, 'pipe.evlm')]).status === 0) assert.equal((await readLaunchFile(join(dir, 'pipe.evlm'))).error, 'missing');
    }
  } finally { await rm(dir, {recursive: true, force: true}); }
});

test('the files and the screens go only to an installed application\'s own document in its top frame', () => {
  const apps = [{id: 'fast-sim', entry: 'experiments/fast-sim/index.html'}, {id: 'scripts', entry: 'experiments/scripts/index.html'}];
  assert.equal(documentApp('eevl://local/experiments/fast-sim/index.html?test=1#x', apps), 'fast-sim');
  assert.equal(documentApp('eevl://local/experiments/fast-sim/help.html', apps), null, 'another page of the package');
  assert.equal(documentApp('eevl://local/index.html', apps), null, 'the Launcher');
  assert.equal(documentApp('https://local/experiments/fast-sim/index.html', apps), null);
  assert.equal(documentApp('null', apps), null, 'an opaque origin');
  const trusted = {kind: 'local', local: true, mainFrame: true, trusted: true};
  const file = {filePath: `${abs}models`, isDirectory: true, fileAccessType: 'writable'};
  for (const permission of ['fullscreen', 'clipboard-sanitized-write', 'window-management']) assert.equal(allowPermission({...trusted, permission}), true, permission);
  assert.equal(allowPermission({...trusted, permission: 'fileSystem', details: file}), true);
  assert.equal(allowPermission({...trusted, permission: 'fileSystem', details: {}}), false, 'no path, no access');
  assert.equal(allowPermission({...trusted, permission: 'fileSystem', details: {filePath: 'relative'}}), false);
  for (const permission of ['fileSystem', 'window-management']) {
    assert.equal(allowPermission({...trusted, mainFrame: false, permission, details: file}), false, `${permission} from a frame`);
    assert.equal(allowPermission({...trusted, trusted: false, permission, details: file}), false, `${permission} from another local page`);
    assert.equal(allowPermission({kind: 'local', local: true, permission, details: file}), false, `${permission} with nothing known`);
  }
  assert.equal(allowPermission({kind: 'local', local: true, mainFrame: false, permission: 'fullscreen'}), true, 'full screen stays for frames (slides)');
  for (const permission of ['media', 'geolocation', 'notifications', 'midi', 'hid', 'serial', 'usb', 'clipboard-read', 'openExternal'])
    assert.equal(allowPermission({...trusted, permission}), false, permission);
  for (const permission of ['fullscreen', 'window-management', 'fileSystem'])
    assert.equal(allowPermission({kind: 'online', local: false, mainFrame: true, permission, details: file}), false, `online ${permission}`);
  assert.equal(allowPermission({kind: 'local', local: false, mainFrame: true, trusted: true, permission: 'fullscreen'}), false, 'a request from another origin');
  assert.equal(allowPermission({kind: null, local: true, mainFrame: true, trusted: true, permission: 'fileSystem', details: file}), false, 'a page the runtime did not create');
});

test('files picked in the system dialog: the local origin and a system path; a known window must show an application', () => {
  const file = {filePath: `${abs}models${process.platform === 'win32' ? '\\' : '/'}a.evlm`, fileAccessType: 'writable'};
  // Electron gives no window for this check (checked in the real runtime by check-d4.mjs, which saves and opens through the dialog).
  assert.equal(allowFileSystemCheck({hasWindow: false, local: true, details: file}), true);
  assert.equal(allowFileSystemCheck({hasWindow: false, local: false, details: file}), false, 'another origin');
  assert.equal(allowFileSystemCheck({hasWindow: false, local: true, details: {filePath: 'relative'}}), false);
  assert.equal(allowFileSystemCheck({hasWindow: false, local: true, details: {}}), false);
  assert.equal(allowFileSystemCheck({hasWindow: true, kind: 'local', local: true, windowApp: 'fast-sim', details: file}), true);
  assert.equal(allowFileSystemCheck({hasWindow: true, kind: 'local', local: true, windowApp: null, details: file}), false, 'a window of another page');
  assert.equal(allowFileSystemCheck({hasWindow: true, kind: 'online', local: true, windowApp: 'fast-sim', details: file}), false);
});

test('a window left outside every screen comes back centred on the main one; a visible one stays', () => {
  const primary = {workArea: {x: 0, y: 0, width: 1920, height: 1040}};
  const projector = {workArea: {x: 1920, y: 0, width: 1280, height: 720}};
  const onProjector = {x: 1920, y: 0, width: 1280, height: 720};
  assert.equal(rescueBounds(onProjector, [primary, projector], primary), null);
  assert.deepEqual(rescueBounds(onProjector, [primary], primary), {x: 320, y: 160, width: 1280, height: 720});
  assert.deepEqual(rescueBounds({x: 5000, y: 0, width: 4000, height: 3000}, [primary], primary), {x: 0, y: 0, width: 1920, height: 1040});
});

test('FastSim opens a file the host gives, as Open does (size limit included)', async () => {
  const app = await readFile(new URL('../experiments/fast-sim/app.js', import.meta.url), 'utf8');
  assert.match(app, /globalThis\.eevlDesktop\.launchFiles\(\)\.then\(\(files\) => \{[\s\S]{0,300}f\.size > MAX_FILE_BYTES[\s\S]{0,400}openModelText\(f\.text, f\.name\)/);
  const core = await readFile(new URL('../experiments/fast-sim/model-core.js', import.meta.url), 'utf8');
  assert.equal(MAX_LAUNCH_BYTES, eval(core.match(/MAX_FILE_BYTES = ([\d *]+);/)[1]), 'the host reads up to the limit of the editor');
});
