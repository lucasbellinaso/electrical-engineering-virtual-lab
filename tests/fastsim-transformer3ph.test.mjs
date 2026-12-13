import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runModel} from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fs3t-'));
let seq = 0;
const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
test.after(() => rmSync(dir, {recursive: true, force: true}));

const C = (id, type, ports, params = {}) => ({id, type, ports, params});
const secondary = (conn1, conn2) => runModel({
  format: 'eevl-fastsim-model', version: 1,
  netlist: {components: [
    C('V', 'vsine3p', {a: 'A', an: '0', b: 'B', bn: '0', c: 'C', cn: '0'}, {Vpk: '100', f: '50'}),
    C('T', 'transformer3ph', {A: 'A', B: 'B', C: 'C', a: 'a', b: 'b', c: 'c', ...(conn1 === 'Y' ? {N: '0'} : {}), ...(conn2 === 'Y' ? {n: '0'} : {})}, {conn1, conn2, n1: '2', n2: '1'}),
    ...['a', 'b', 'c'].map((n) => C('R' + n, 'resistor', {p: n, n: '0'}, {R: '1000'})),
    ...['a', 'b', 'c'].map((n) => C('VM' + n, 'voltmeter', {p: n, v: 's' + n}, {grounded: '1'})),
    ...['a', 'b', 'c'].map((n) => C('P' + n, 'probe', {u: 's' + n}, {name: 'u' + n})),
  ]},
  simulation: {tStop: 0.02, dt: 1e-5, decimation: 1},
}, {}, {loader});
const peak = (y) => y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const phase = (res, name) => { const w = 2 * Math.PI * 50; let s = 0, c = 0; res.t.forEach((t, k) => { if (k) { s += res.signals[name][k] * Math.sin(w * t); c += res.signals[name][k] * Math.cos(w * t); } }); return Math.atan2(c, s) * 180 / Math.PI; };
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) < tol, `${m}: ${a} != ${b}`);

test('Y-Y halves the phase voltage with no phase shift', async () => {
  const res = await secondary('Y', 'Y');
  for (const n of ['ua', 'ub', 'uc']) near(peak(res.signals[n]), 50, 0.5, n);
  near(phase(res, 'ua'), 0, 0.5, 'phase a');
  near(phase(res, 'ub'), -120, 0.5, 'phase b');
});

test('delta primary, star secondary: sqrt(3) larger and shifted by 30 degrees', async () => {
  const res = await secondary('D', 'Y');
  near(peak(res.signals.ua), 50 * Math.sqrt(3), 1, 'peak');
  near(phase(res, 'ua'), 30, 0.5, 'phase a');
});
