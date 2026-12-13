// The signal source kinds: duty of the triangular carrier, pulse (SPICE PULSE), points (PWL / steps) and random.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runModel} from '../assets/js/fastsim/runner.js';
import { BLOCKS } from '../assets/js/fastsim/blocks.js';

const signal = (type, params, dt = 1e-6) => {
  const B = BLOCKS[type], s = B.init(params, {id: 'X', dt});
  return {B, s, at: (t, left = false) => { const o = [new Float64Array(1)]; B.output(s, [], o, {t, dt, left}); return o[0][0]; }};
};
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-4, `${m}: ${a} != ${b}`);

test('carrier duty: symmetric by default, sawtooth at 1 and 0, breaks at the corners', () => {
  const tri = signal('carrier', {f: 1000, min: 0, max: 1});
  near(tri.at(0.25e-3), 0.5, 'rise'); near(tri.at(0.5e-3), 1, 'peak');
  const d = signal('carrier', {f: 1000, min: 0, max: 1, duty: 0.2});
  near(d.at(0.2e-3), 1, 'peak at duty'); near(d.at(0.6e-3), 0.5, 'fall');
  assert.deepEqual(d.B.breaks(d.s, 0.1999e-3, 1e-6).map((v) => Math.round(v * 1e9)), [100]);
  const up = signal('carrier', {f: 1000, min: 0, max: 1, duty: 1});
  near(up.at(0.75e-3), 0.75, 'saw'); near(up.at(1e-3), 0, 'after the jump'); near(up.at(1e-3, true), 1, 'left limit');
  near(signal('carrier', {f: 1000, min: 0, max: 1, duty: 0}).at(0.25e-3), 0.75, 'falling saw');
  assert.throws(() => signal('carrier', {f: 1, duty: 2}), /duty/);
});

test('pulse follows PULSE(v1 v2 td tr tf pw per)', () => {
  const p = signal('pulse', {timing: 'times', v1: 1, v2: 5, td: 1e-3, tr: 1e-4, tf: 2e-4, pw: 3e-4, per: 1e-3});
  near(p.at(0), 1, 'before'); near(p.at(1.05e-3), 3, 'rising'); near(p.at(1.2e-3), 5, 'high'); near(p.at(1.5e-3), 3, 'falling'); near(p.at(1.8e-3), 1, 'low'); near(p.at(2.2e-3), 5, 'next period');
  const ideal = signal('pulse', {timing: 'times', v1: 0, v2: 1, td: 0, tr: 0, tf: 0, pw: 5e-4, per: 1e-3});
  near(ideal.at(0), 1, 'edge'); near(ideal.at(5e-4), 0, 'fall edge'); near(ideal.at(5e-4, true), 1, 'left of the fall edge');
});

test('pulse by frequency and duty cycle (PWM)', () => {
  const p = signal('pulse', {timing: 'freq', v1: 0, v2: 1, td: 0, f: 1000, duty: 0.3});
  near(p.at(0.1e-3), 1, 'on'); near(p.at(0.31e-3), 0, 'off'); near(p.at(1.1e-3), 1, 'next period');
  near(signal('pulse', {timing: 'freq', v1: 0, v2: 1, td: 0, f: 1000, duty: 1}).at(0.999e-3), 1, 'always on');
  near(signal('pulse', {timing: 'freq', v1: 0, v2: 1, td: 0, f: 1000, duty: 0}).at(0), 0, 'always off');
  assert.throws(() => signal('pulse', {timing: 'freq', v1: 0, v2: 1, td: 0, f: 1000, duty: 1.5}), /duty/);
});

test('points: linear or steps, first and last value hold', () => {
  const args = {t: [1, 2, 4], y: [10, 20, 0]};
  const lin = signal('points', {...args, interp: 'linear'}), stp = signal('points', {...args, interp: 'steps'});
  for (const [t, a, b] of [[0, 10, 10], [1.5, 15, 10], [2, 20, 20], [3, 10, 20], [9, 0, 0]]) { near(lin.at(t), a, `linear ${t}`); near(stp.at(t), b, `steps ${t}`); }
  assert.throws(() => signal('points', {t: [0, 0], y: [1, 2]}), /crescentes/);
});

test('random: held for the period, repeatable by seed, with the asked statistics', () => {
  const args = {dist: 'uniform', mean: 0, sigma: 1, min: 2, max: 4, period: 1, seed: 7};
  const u = signal('random', args);
  assert.equal(u.at(0.1), u.at(0.9)); assert.notEqual(u.at(0.5), u.at(1.5));
  assert.equal(u.at(5.5), signal('random', args, 1e-3).at(5.5));
  assert.notEqual(u.at(5.5), signal('random', {...args, seed: 8}).at(5.5));
  const stats = (src) => { const v = Array.from({length: 20000}, (_, k) => src.at(k + 0.5)); const m = v.reduce((a, b) => a + b, 0) / v.length; return [m, Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length), Math.min(...v), Math.max(...v)]; };
  const [mean, , lo, hi] = stats(u);
  assert.ok(Math.abs(mean - 3) < 0.02 && lo >= 2 && hi <= 4);
  const [gm, gs] = stats(signal('random', {...args, dist: 'gaussian', mean: 1, sigma: 2}));
  assert.ok(Math.abs(gm - 1) < 0.05 && Math.abs(gs - 2) < 0.05, `${gm} ${gs}`);
});

test('the new kinds run inside a model (their string parameters are not read as variables)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'eevl-fssig-'));
  let seq = 0;
  const loader = (code) => { const file = join(dir, `m${seq++}.mjs`); writeFileSync(file, code); return import(pathToFileURL(file).href); };
  const C = (id, type, ports, params = {}) => ({id, type, ports, params});
  try {
    const res = await runModel({format: 'eevl-fastsim-model', version: 1, netlist: {components: [
      C('A', 'pulse', {y: 'a'}), C('B', 'points', {y: 'b'}, {t: '[0 0.5]', y: '[1 3]', interp: 'steps'}), C('R', 'random', {y: 'r'}, {dist: 'uniform', period: '0.1'}),
      C('P1', 'probe', {u: 'a'}, {name: 'a'}), C('P2', 'probe', {u: 'b'}, {name: 'b'}), C('P3', 'probe', {u: 'r'}, {name: 'r'}),
    ]}, simulation: {tStop: 1, dt: 1e-3, decimation: 1}}, {}, {loader});
    assert.equal(res.signals.b.at(-1), 3);
    assert.ok(Math.abs(res.signals.r.at(-1)) <= 1);
  } finally { rmSync(dir, {recursive: true, force: true}); }
});
