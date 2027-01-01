// EEVL Desktop D4: files given by the system, permissions of local and online pages, and windows left outside every
// screen (desktop/src/host-rules.mjs). The runtime itself is checked by desktop/scripts/check-d4.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {FILE_TYPES, allowPermission, launchFiles, rescueBounds} from '../desktop/src/host-rules.mjs';

const abs = process.platform === 'win32' ? 'C:\\Users\\a\\' : '/home/a/';

test('files of the command line: absolute paths with a known format, flags and other files ignored', () => {
  assert.deepEqual(launchFiles([`${abs}aula.evlm`, `${abs}lib.EVLIB`, '--eevl-app=fast-sim', 'relative.evlm', `${abs}notes.txt`, `${abs}x.evlm.exe`, '-psn_0_1']),
    [{path: `${abs}aula.evlm`, app: 'fast-sim'}, {path: `${abs}lib.EVLIB`, app: 'fast-sim'}]);
  assert.deepEqual(Object.keys(FILE_TYPES).sort(), ['.evlib', '.evlm'], 'only the formats FastSim already opens');
});

test('permissions: local pages get full screen, clipboard, screen placement and the files the person picks; nothing else', () => {
  const local = {kind: 'local', local: true};
  for (const permission of ['fullscreen', 'clipboard-sanitized-write', 'window-management']) assert.equal(allowPermission({...local, permission}), true, permission);
  assert.equal(allowPermission({...local, permission: 'fileSystem', details: {filePath: `${abs}models`, isDirectory: true, fileAccessType: 'writable'}}), true);
  assert.equal(allowPermission({...local, permission: 'fileSystem', details: {}}), false, 'no path, no access');
  assert.equal(allowPermission({...local, permission: 'fileSystem', details: {filePath: 'relative'}}), false);
  for (const permission of ['media', 'geolocation', 'notifications', 'midi', 'hid', 'serial', 'usb', 'clipboard-read', 'openExternal'])
    assert.equal(allowPermission({...local, permission}), false, permission);
  for (const permission of ['fullscreen', 'window-management', 'fileSystem'])
    assert.equal(allowPermission({kind: 'online', local: false, permission, details: {filePath: `${abs}x`}}), false, `online ${permission}`);
  assert.equal(allowPermission({kind: 'local', local: false, permission: 'fullscreen'}), false, 'a local window showing another origin');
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
  assert.match(app, /globalThis\.eevlDesktop\.launchFiles\(\)\.then\(\(files\) => \{[\s\S]{0,300}f\.size > MAX_FILE_BYTES[\s\S]{0,300}openModelText\(f\.text, f\.name\)/);
});
