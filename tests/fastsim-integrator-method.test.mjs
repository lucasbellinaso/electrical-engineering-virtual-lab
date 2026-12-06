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

test('tustin integrator in a feedback loop uses the predictive rule (note logged); explicit method is silent and equals it', async () => {
  const loop = (method) => [C('G', 'gain', { u: 'y', y: 'm' }, { K: -1 }), C('S', 'step', { y: 'r' }, { t0: 0, before: 0, after: 1 }), C('A', 'sum', { u1: 'r', u2: 'm', y: 'e' }, { signs: '++' }),
    C('I', 'integrator', { u: 'e', y: 'y' }, { x0: 0, ...(method ? { method } : {}) }), probe('y')];
  const a = [], b = [], c = [];
  const ra = await run(loop(), a), rb = await run(loop('predictive'), b), rc = await run(loop('euler'), c);
  assert.ok(a.some((m) => /I: .*preditivo/.test(m)), a.join('|'));
  assert.ok(!b.some((m) => /preditivo/.test(m)) && !c.some((m) => /preditivo/.test(m)));
  assert.deepEqual(Array.from(ra.signals.y), Array.from(rb.signals.y));
  const err = (r) => Math.max(...Array.from(r.t, (t, k) => Math.abs(r.signals.y[k] - (1 - Math.exp(-t)))));
  assert.ok(err(ra) < 1e-3 && err(ra) < err(rc) / 4, `predictive ${err(ra)} vs euler ${err(rc)}`);   // first-order step response: second order vs first order
});

// ---- multi-stage rules over the signal loop (heun, rk4, rosenbrock) ----
const decay = (method, lam, sim) => [C('G', 'gain', { u: 'y', y: 'm' }, { K: -lam }), C('I', 'integrator', { u: 'm', y: 'y' }, { x0: 1, method }), probe('y')];
const finalAbs = async (method, lamDt, steps = 40) => { const r = await run(decay(method, lamDt / 0.01), null, { dt: 0.01, tStop: 0.01 * steps }); return Math.abs(r.signals.y[r.signals.y.length - 1]); };

test('multi-stage rules follow x\' = -x with their order of accuracy (dt = 0.01)', async () => {
  const exact = Math.exp(-1);
  const err = async (m) => Math.abs((await run(decay(m, 1), null, { dt: 0.01, tStop: 1 })).signals.y.at(-1) - exact);
  const [eu, he, rk, ro] = [await err('euler'), await err('heun'), await err('rk4'), await err('rosenbrock')];
  assert.ok(he < eu / 20, `heun ${he} vs euler ${eu}`);
  assert.ok(rk < 1e-10, `rk4 ${rk}`);
  assert.ok(ro < eu / 20, `rosenbrock ${ro}`);
});

test('stability limits on x\' = -λx: |λ dt| = 1.8 (euler ok, predictive unstable), 2.5 (heun and euler unstable, rk4 ok), 50 (only rosenbrock decays)', async () => {
  assert.ok(await finalAbs('euler', 1.8) < 1e-3 && await finalAbs('heun', 1.8) < 1e-3 && await finalAbs('rk4', 1.8) < 1e-3 && await finalAbs('rosenbrock', 1.8) < 1e-3);
  assert.ok(await finalAbs('predictive', 1.8) > 1e3, 'predictive limit is ~1');
  assert.ok(await finalAbs('euler', 2.5) > 1e3 && await finalAbs('heun', 2.5) > 1e3);
  assert.ok(await finalAbs('rk4', 2.5) < 1e-3, 'rk4 limit ~2.78');
  assert.ok(await finalAbs('rk4', 3.5) > 1e3);
  assert.ok(await finalAbs('rosenbrock', 50) < 1e-6, 'linearly implicit: stable for stiff steps');
});

test('simulation.integration is the default of integrators without a method; a block method overrides it; text model accepts it', async () => {
  const comps = (m) => [C('G', 'gain', { u: 'y', y: 'm' }, { K: -300 }), C('I', 'integrator', { u: 'm', y: 'y' }, { x0: 1, ...(m ? { method: m } : {}) }), probe('y')];
  const s = { dt: 0.01, tStop: 0.4, integration: 'rosenbrock' };
  assert.ok(Math.abs((await run(comps(), null, s)).signals.y.at(-1)) < 1e-6, 'follows the simulation setting');
  assert.ok(Math.abs((await run(comps('euler'), null, s)).signals.y.at(-1)) > 1e3, 'block method euler overrides it (unstable at lambda dt = 3)');
  const { parseModelText, printModelText } = await import('../assets/js/fastsim/text-model.js');
  const r = parseModelText('model m\n  netlist\n    P = probe(u=a, name=\'a\')\n  end\n  simulation tStop=1 dt=0.01 integration=rk4\nend\n');
  assert.ok(r.ok, JSON.stringify(r.errors)); assert.equal(r.model.simulation.integration, 'rk4');
  assert.match(printModelText(r.model), /integration=rk4/);
  await assert.rejects(() => run(comps(), null, { integration: 'bogus' }), /integration/);
});

test('multi-stage: sampled controller and stateless plant function in the loop (pendulum example) give the same closed loop with rk4, heun and rosenbrock', async () => {
  const { readFileSync } = await import('node:fs');
  const { parseModelText } = await import('../assets/js/fastsim/text-model.js');
  const text = readFileSync(new URL('../experiments/fast-sim/examples/pendulum-observer.evlm', import.meta.url), 'utf8');
  for (const m of ['rk4', 'heun', 'rosenbrock']) {
    const r = parseModelText(text.replace('method=predictive', `method=${m}`));
    assert.ok(r.ok, JSON.stringify(r.errors));
    const res = await runModel(r.model, {}, { loader });
    assert.ok(Math.abs(res.signals.y.at(-1) - 0.5) < 0.01 && Math.abs(res.signals.th.at(-1) - Math.PI) < 0.01, `${m}: y=${res.signals.y.at(-1)}`);
  }
});
