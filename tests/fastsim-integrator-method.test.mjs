// Integrator rule (docs/FAST-SIM.md): Tustin (trapezoidal) by default, Euler on request or inside a feedback loop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsim-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, sim = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1, dt: 0.01, decimation: 1, ...sim } });
const probe = (n) => C(`P_${n}`, 'probe', { u: n }, { name: n });
const run = (comps, logs, sim) => runModel(model(comps, sim), {}, { loader, onLog: (s) => logs?.push(s) });

test('tustin is the default: ramp u = 2t integrates to t^2 exactly (Euler lags by dt*t); x0 is the first output', async () => {
  const comps = (method) => [C('R', 'ramp', { y: 'u' }, { slope: 2 }), C('I', 'integrator', { u: 'u', y: 'y' }, { x0: 1, ...(method ? { method } : {}) }), probe('y')];
  const d = await run(comps());
  assert.equal(d.signals.y[0], 1);
  d.t.forEach((t, k) => assert.ok(Math.abs(d.signals.y[k] - (1 + t * t)) < 1e-12, `k=${k}`));
  const e = await run(comps('euler'));
  const k = e.t.length - 1;
  assert.ok(Math.abs(e.signals.y[k] - (1 + e.t[k] ** 2) + 0.01 * e.t[k]) < 1e-9, 'Euler: y_k = x0 + dt*sum u_{j<k} lags by dt*t');
});

test('tustin integrator in a feedback loop falls back to Euler with a warning; explicit method=euler is silent', async () => {
  const loop = (method) => [C('G', 'gain', { u: 'y', y: 'm' }, { K: -1 }), C('S', 'step', { y: 'r' }, { t0: 0, before: 0, after: 1 }), C('A', 'sum', { u1: 'r', u2: 'm', y: 'e' }, { signs: '++' }),
    C('I', 'integrator', { u: 'e', y: 'y' }, { x0: 0, ...(method ? { method } : {}) }), probe('y')];
  const a = [], b = [];
  const ra = await run(loop(), a), rb = await run(loop('euler'), b);
  assert.ok(a.some((m) => /I: .*Euler/.test(m)), a.join('|'));
  assert.ok(!b.some((m) => /Euler/.test(m)));
  assert.deepEqual(Array.from(ra.signals.y), Array.from(rb.signals.y));
  assert.ok(Math.abs(ra.signals.y[ra.signals.y.length - 1] - (1 - Math.exp(-1))) < 0.01, 'first order step response');
});
