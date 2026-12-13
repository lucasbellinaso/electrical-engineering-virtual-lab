import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FASTSIM_CATEGORIES, fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {runModel} from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsms-'));
let seq = 0;
const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));

const cat = (id) => FASTSIM_CATEGORIES.find((c) => c.id === id)?.types ?? [];
const listed = FASTSIM_CATEGORIES.flatMap((c) => c.types);

test('palette: sources in Electrical, one transformer, one signal source, scope', () => {
  for (const t of ['vdc', 'vsine', 'idc', 'isine', 'transformer']) assert.ok(cat('electrical').includes(t), t);
  assert.deepEqual([...cat('io')].sort(), ['constant', 'from_file', 'probe', 'to_file']);
  for (const t of ['vgnd', 'vsine3', 'vsine3p', 'isine3p', 'vsinec', 'vsine3pc', 'isinec', 'isine3pc', 'cinductor', 'transformer3', 'step', 'sine', 'ramp', 'carrier']) {
    assert.ok(!listed.includes(t), t + ' is not in the palette');
    assert.ok(fastsimDomain.types[t], t + ' still opens');
  }
});

test('families share the prefix, so the properties convert between them', () => {
  for (const d of Object.values(fastsimDomain.types)) {
    for (const o of d.variants?.options ?? []) assert.equal(fastsimDomain.types[o.type].prefix, d.prefix, o.type);
  }
});

test('three-phase voltage and AC current sources', async () => {
  const C = (id, type, ports, params = {}) => ({id, type, ports, params});
  const res = await runModel({
    format: 'eevl-fastsim-model', version: 1,
    netlist: {components: [
      C('V', 'vsine3p', {a: 'a', an: '0', b: 'b', bn: '0', c: 'c', cn: '0'}, {Vpk: '10', f: '50'}),
      C('Ra', 'resistor', {p: 'a', n: '0'}, {R: '1'}), C('Rb', 'resistor', {p: 'b', n: '0'}, {R: '1'}), C('Rc', 'resistor', {p: 'c', n: '0'}, {R: '1'}),
      C('I', 'isine', {p: '0', n: 'x'}, {Ipk: '2', f: '50'}), C('Rx', 'resistor', {p: 'x', n: '0'}, {R: '3'}),
      ...['a', 'b', 'c', 'x'].map((n) => C('VM' + n, 'voltmeter', {p: n, v: 's' + n}, {grounded: '1'})),
      ...['a', 'b', 'c', 'x'].map((n) => C('P' + n, 'probe', {u: 's' + n}, {name: 'u' + n})),
    ]},
    simulation: {tStop: 0.005, dt: 1e-5, decimation: 1},
  }, {}, {loader});
  const at = (name) => res.signals[name].at(-1), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} != ${b}`);
  const w = 2 * Math.PI * 50 * 0.005;
  near(at('ua'), 10 * Math.sin(w));
  near(at('ub'), 10 * Math.sin(w - 2 * Math.PI / 3));
  near(at('uc'), 10 * Math.sin(w + 2 * Math.PI / 3));
  near(Math.abs(at('ux')), 6 * Math.sin(w));
});

test('AC sources with external control: amplitude, frequency and common phase from signals; open pins use the properties', async () => {
  const C = (id, type, ports, params = {}) => ({id, type, ports, params});
  const res = await runModel({
    format: 'eevl-fastsim-model', version: 1,
    netlist: {components: [
      C('A', 'constant', {y: 'amp'}, {value: '10'}), C('F', 'step', {y: 'freq'}, {t0: '0.01', before: '50', after: '100'}), C('P', 'constant', {y: 'ph'}, {value: '30'}),
      C('V', 'vsine3pc', {a: 'a', an: '0', b: 'b', bn: '0', c: 'c', cn: '0', amp: 'amp', f: 'freq', ph: 'ph'}),
      C('I', 'isinec', {p: '0', n: 'x'}, {Ipk: '2', f: '50'}), C('Rx', 'resistor', {p: 'x', n: '0'}, {R: '3'}),
      ...['a', 'b', 'c'].map((n) => C('R' + n, 'resistor', {p: n, n: '0'}, {R: '1'})),
      ...['a', 'b', 'c', 'x'].map((n) => C('VM' + n, 'voltmeter', {p: n, v: 's' + n}, {grounded: '1'})),
      ...['a', 'b', 'c', 'x'].map((n) => C('P' + n, 'probe', {u: 's' + n}, {name: 'u' + n})),
    ]},
    simulation: {tStop: 0.0125, dt: 1e-5, decimation: 1},
  }, {}, {loader});
  const at = (name) => res.signals[name].at(-1), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-3, `${a} != ${b}`);
  const t = 0.0125 - 1e-5;   // a source driven by a signal answers one step later, as every controlled source
  const th = 2 * Math.PI * (50 * 0.01 + 100 * (t - 0.01)), ph = Math.PI / 6;
  near(at('ua'), 10 * Math.sin(th + ph));
  near(at('ub'), 10 * Math.sin(th + ph - 2 * Math.PI / 3));
  near(at('uc'), 10 * Math.sin(th + ph + 2 * Math.PI / 3));
  near(Math.abs(at('ux')), Math.abs(6 * Math.sin(2 * Math.PI * 50 * t)));
});
