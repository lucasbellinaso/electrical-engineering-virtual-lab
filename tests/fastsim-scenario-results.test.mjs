// The results kept for each scenario (experiments/fast-sim/scenario-results.js) and the .zip they go out in (assets/js/zip-store.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {circuitSign, createScenarioResults, fileName, resultsBudget, uniqueNames, valuesSign, writeFolders} from '../experiments/fast-sim/scenario-results.js';
import {crc32, zipStore} from '../assets/js/zip-store.js';

const msg = (n) => ({t: new Float64Array(n)});

test('a result is of one model: another sign makes it outdated, and going back makes it good again', () => {
  const r = createScenarioResults(); assert.equal(r.kind('a', '1'), '');
  r.set('a', {msg: msg(4), sign: '1'}); assert.deepEqual([r.kind('a', '1'), r.kind('a', '2'), r.kind('a', '1')], ['done', 'old', 'done']);
  r.set('b', {failed: true, sign: '1'}); assert.deepEqual([r.kind('b', '1'), r.kind('b', '2')], ['failed', '']);
  const copy = createScenarioResults(); copy.importState(r.exportState()); assert.equal(copy.get('a').msg, r.get('a').msg); copy.importState(null); assert.equal(copy.size, 0); assert.equal(copy.exportState(), null);
});

test('past the limit the oldest results leave and are named; one that alone is past it is not kept, and the others stay', () => {
  const r = createScenarioResults({budget: 3000});
  for (const n of ['a', 'b', 'c']) assert.deepEqual(r.set(n, {msg: msg(100), sign: ''}), {out: [], kept: true});
  assert.deepEqual(r.set('a', {msg: msg(120), sign: ''}).out, [], 'the same scenario again takes its own place'); assert.deepEqual(r.set('d', {msg: msg(200), sign: ''}).out, ['b', 'c']);
  assert.deepEqual(r.set('e', {msg: msg(1000), sign: ''}), {out: [], kept: false}); assert.deepEqual(['e', 'a', 'd'].map((n) => r.kind(n, '')), ['', 'done', 'done']);
  assert.deepEqual(r.set('a', {msg: msg(1000), sign: ''}), {out: [], kept: false}); assert.equal(r.get('a'), null, 'the old result of the same scenario does not stand for the new one');
  const alone = createScenarioResults({budget: 3000}); assert.deepEqual(alone.set('x', {msg: msg(1000), sign: ''}), {out: [], kept: false}); assert.equal(alone.size, 0);
  assert.ok(resultsBudget({deviceMemory: 2}) < resultsBudget({deviceMemory: 4}) && resultsBudget({deviceMemory: 4}) < resultsBudget({}));
});

test('the sign: order, the way a number is written and what is in the simulation as usual do not count', () => {
  assert.equal(valuesSign({a: '1e-3', b: 'x', '@off:R1': false, c: undefined}), valuesSign({b: 'x', a: 0.001}));
  for (const other of [{a: 0.002, b: 'x'}, {a: 0.001, b: 'y'}, {a: 0.001, b: 'x', '@off:R1': true}]) assert.notEqual(valuesSign(other), valuesSign({a: 0.001, b: 'x'}));
  const c = {id: 'R1', type: 'resistor', params: {R: 1}, position: {x: 0, y: 0}}, w = {id: 'W1', from: {componentId: 'R1', portId: 'p'}, to: {junctionId: 'J'}, vertices: []}, base = circuitSign({components: [c], wires: [w]});
  assert.equal(circuitSign({components: [{...c, position: {x: 9, y: 9}, group: 'g', disabled: true}], wires: [{...w, vertices: [{x: 1, y: 1}]}]}), base);
  assert.notEqual(circuitSign({components: [{...c, params: {R: 2}}], wires: [w]}), base); assert.notEqual(circuitSign({components: [c], wires: []}), base);
});

test('names that any system takes, each once', () => {
  assert.equal(fileName('Fig. 7(a), 9(c): irradiance 50 to 1000 W/m2'), 'Fig. 7(a), 9(c)_ irradiance 50 to 1000 W_m2');
  assert.deepEqual(['../..', 'a. ', '', '  ', 'à noite'].map((x) => fileName(x)), ['_', 'a', 'cenario', 'cenario', 'à noite']);
  assert.deepEqual(['CON', 'nul.csv', 'Com1', 'LPT9.txt', 'AUX .x', 'console', 'com', 'COM10'].map((x) => fileName(x)), ['CON_', 'nul_.csv', 'Com1_', 'LPT9_.txt', 'AUX_ .x', 'console', 'com', 'COM10']);
  assert.deepEqual(uniqueNames(['a', 'A', 'a', 'b'], ['B']), ['a', 'A (2)', 'a (3)', 'b (2)']);
});

test('in a folder: a new one for each scenario, and nothing that was there is written over', async () => {
  const dir = () => { const m = new Map(); return {m, async *keys() { yield* m.keys(); }, async getDirectoryHandle(n) { if (!m.has(n)) m.set(n, dir()); return m.get(n); },
    async getFileHandle(n) { return {async createWritable() { return {async write(d) { m.set(n, d); }, async close() {}}; }}; }}; };
  const root = dir(); (await root.getDirectoryHandle('Sol')).m.set('x', 1);
  assert.deepEqual(await writeFolders(root, [{folder: 'Sol', files: [{name: 'a.csv', data: 5}]}, {folder: 'Sombra', files: []}]), ['Sol (2)', 'Sombra']);
  assert.deepEqual([...root.m.get('Sol').m.keys()], ['x']); assert.equal(root.m.get('Sol (2)').m.get('a.csv'), 5);
});

test('the .zip is read by another program, with folders, accents and an empty file', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const files = [{name: 'Irradiância/sinais.csv', data: new TextEncoder().encode('t,v\n0,1\n')}, {name: 'Irradiância/figura-1.png', data: Uint8Array.from({length: 300}, (_, i) => i & 255)}, {name: 'b/vazio.txt', data: new Uint8Array()}];
  const path = join(mkdtempSync(join(tmpdir(), 'zip-')), 'a.zip'); writeFileSync(path, zipStore(files, new Date(2026, 11, 23, 18, 5, 10)));
  const read = JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,json,sys\nz=zipfile.ZipFile(sys.argv[1])\nprint(json.dumps([z.testzip(),[[i.filename,list(z.read(i)),list(i.date_time)] for i in z.infolist()]]))', path]).toString());
  assert.equal(read[0], null); assert.deepEqual(read[1].map(([n, d]) => [n, d]), files.map((f) => [f.name, [...f.data]])); assert.deepEqual(read[1][0][2], [2026, 12, 23, 18, 5, 10]);
});
