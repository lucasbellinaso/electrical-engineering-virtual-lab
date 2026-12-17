// Latch SR do FastSim (docs/FAST-SIM.md, `latch`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fslatch-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const T = 1e-5;
/** Period mean (T) of the voltage at node `p`, asked on a voltmeter: the series `analysis_VM_mean`. */
const VM = (p) => C('VM', 'voltmeter', { p, n: '0', v: 'vm' }, { analysisMean: true, analysisPeriod: String(T) });
const run = async (components, simulation) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation }, {}, { loader });

/** S = começo do período (saw < 0,1), R = saw >= d: PWM com razão cíclica d. */
async function duty(d, out, extra = {}) {
  const r = await run([C('G', 'ground', { p: '0' }), C('V', 'vdc', { p: 'in', n: '0' }, { V: '1' }),
    C('S', 'switch', { p: 'in', n: 'o', g: out }, { Ron: 1e-6, Roff: 1e9 }), C('R', 'resistor', { p: 'o', n: '0' }, { R: '10' }), VM('o'),
    C('SAW', 'carrier', { y: 'saw' }, { f: '100e3', min: '0', max: '1', duty: '1' }), C('P', 'probe', { u: 'saw' }, { name: 'saw' }),
    C('H', 'constant', { y: 'h' }, { value: '0.1' }), C('D', 'constant', { y: 'd' }, { value: String(d) }),
    C('A', 'compare', { a: 'saw', b: 'h', y: 's' }, { op: '<' }), C('B', 'compare', { a: 'saw', b: 'd', y: 'r' }, { op: '>=' }),
    C('L', 'latch', { s: 's', r: 'r', q: 'q', qn: 'qn' }, extra)],
    { tStop: 20 * T, dt: T / 37, decimation: 1, switchingEvents: true });
  const v = r.signals[Object.keys(r.signals).find((k) => /_mean$/.test(k))];
  return Array.from(v.length === 1 ? v[0] : v).slice(-5);
}
const near = (list, x) => list.forEach((v) => assert.ok(Math.abs(v - x) < 1e-3, `${v} vs ${x}`));

test('latch SR: PWM por set/reset com instante exato, q e qn', async () => {
  near(await duty(0.313, 'q'), 0.313);
  near(await duty(0.313, 'qn'), 0.687);
});

test('latch SR: pulso de reset menor que o passo não se perde', async () => {
  // R só é verdadeiro numa janela de 0,5% do período (o passo é 2,7%)
  const r = await run([C('G', 'ground', { p: '0' }), C('V', 'vdc', { p: 'in', n: '0' }, { V: '1' }),
    C('S', 'switch', { p: 'in', n: 'o', g: 'q' }, { Ron: 1e-6, Roff: 1e9 }), C('R', 'resistor', { p: 'o', n: '0' }, { R: '10' }), VM('o'),
    C('SAW', 'carrier', { y: 'saw' }, { f: '100e3', min: '0', max: '1', duty: '1' }), C('P', 'probe', { u: 'saw' }, { name: 'saw' }),
    C('H', 'constant', { y: 'h' }, { value: '0.1' }), C('D', 'constant', { y: 'd' }, { value: '0.4' }), C('E', 'constant', { y: 'e' }, { value: '0.405' }),
    C('A', 'compare', { a: 'saw', b: 'h', y: 's' }, { op: '<' }), C('B1', 'compare', { a: 'saw', b: 'd', y: 'c1' }, { op: '>=' }), C('B2', 'compare', { a: 'saw', b: 'e', y: 'c2' }, { op: '<' }),
    C('AND', 'logic', { u1: 'c1', u2: 'c2', y: 'r' }, { op: 'and' }), C('L', 'latch', { s: 's', r: 'r', q: 'q', qn: 'qn' })],
  { tStop: 20 * T, dt: T / 37, decimation: 1, switchingEvents: true });
  const v = r.signals[Object.keys(r.signals).find((k) => /_mean$/.test(k))];
  near(Array.from(v.length === 1 ? v[0] : v).slice(-5), 0.4);
});

test('latch SR: S = R = 1 segue a prioridade; q0 é o estado inicial', async () => {
  const at = async (s, r, params) => {
    const out = await run([C('S', 'constant', { y: 's' }, { value: String(s) }), C('R', 'constant', { y: 'r' }, { value: String(r) }),
      C('L', 'latch', { s: 's', r: 'r', q: 'q', qn: 'qn' }, params), C('P', 'probe', { u: 'q' }, { name: 'q' })], { tStop: 1e-3, dt: 1e-4, decimation: 1 });
    return Number(Array.from(out.signals.q.length === 1 ? out.signals.q[0] : out.signals.q).at(-1));
  };
  assert.equal(await at(1, 1), 0);
  assert.equal(await at(1, 1, { priority: 'set' }), 1);
  assert.equal(await at(0, 0), 0);
  assert.equal(await at(0, 0, { q0: '1' }), 1);
});
