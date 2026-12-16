// Entradas de comando (reset e pausa do integrador, S e R do latch) sem ligação valem 0: a simulação roda (docs/FAST-SIM.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { validateFlat } from '../assets/js/fastsim/model.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-open-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const probe = (n) => C(`P_${n}`, 'probe', { u: n }, { name: n });
const run = (comps, sim = {}) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: comps }, simulation: { tStop: 1, dt: 1e-3, decimation: 1, ...sim } }, {}, { loader });
const Y = (d, n = 'y') => Array.from(d.signals[n]);

test('integrador com reset e pausa sem nada ligado nesses pinos integra normalmente', async () => {
  for (const layout of ['reset', 'reset-pause', 'wrap-pause']) for (const domain of ['continuous', 'discrete']) {
    const open = await run([C('K', 'constant', { y: 'u' }, { value: 1 }), C('I', 'integrator', { u: 'u', y: 'y' }, { layout, domain, ...(domain === 'discrete' ? { Ts: 0.01, imethod: 'forward' } : {}), lower: '-1000', upper: '1000' }), probe('y')]);
    const plain = await run([C('K', 'constant', { y: 'u' }, { value: 1 }), C('I', 'integrator', { u: 'u', y: 'y' }, { layout: 'normal', domain, ...(domain === 'discrete' ? { Ts: 0.01, imethod: 'forward' } : {}), lower: '-1000', upper: '1000' }), probe('y')]);
    Y(open).forEach((v, k) => assert.ok(Math.abs(v - Y(plain)[k]) < 1e-9, `${layout} ${domain} k=${k}`));   // wrap-pause: rounding of the modulo
  }
});

test('só o reset ligado (pausa aberta) e só a pausa ligada (reset aberto) continuam funcionando', async () => {
  const d = await run([C('K', 'constant', { y: 'u' }, { value: 1 }), C('R', 'constant', { y: 'rst' }, { value: 1 }), C('I', 'integrator', { u: 'u', r: 'rst', y: 'y' }, { layout: 'reset-pause', x0: '0.5' }), probe('y')], { integration: 'euler' });
  Y(d).slice(2).forEach((v) => assert.equal(v, 0.5));
  const e = await run([C('K', 'constant', { y: 'u' }, { value: 1 }), C('H', 'constant', { y: 'hold' }, { value: 1 }), C('I', 'integrator', { u: 'u', h: 'hold', y: 'y' }, { layout: 'reset-pause', x0: '0.25' }), probe('y')], { integration: 'euler' });
  Y(e).slice(2).forEach((v) => assert.equal(v, 0.25));
});

test('latch com só S ligado (R aberto = 0) trava em 1; sem nenhum ligado mantém q0', async () => {
  const d = await run([C('S', 'step', { y: 's' }, { t0: 0.3, before: 0, after: 1 }), C('L', 'latch', { s: 's', q: 'q' }, {}), probe('q')]);
  const q = Y(d, 'q'); assert.equal(q[0], 0); assert.equal(q.at(-1), 1);
  const e = await run([C('L', 'latch', { q: 'q' }, { q0: '1' }), probe('q')]); Y(e, 'q').forEach((v) => assert.equal(v, 1));
});

test('a entrada de sinal u continua obrigatória; pinos de comando abertos não geram erro de validação', () => {
  const flat = (comps) => ({ components: comps, nets: [{ id: 'u' }], simulation: {} });
  const ok = validateFlat({ ...flat([C('K', 'constant', { y: 'u' }, { value: 1 }), C('I', 'integrator', { u: 'u', y: 'y' }, { layout: 'reset-pause' })]), nets: [{ id: 'u' }, { id: 'y' }] });
  assert.equal(ok.errors.filter((e) => /\.(r|h)\b/.test(e)).length, 0, ok.errors.join(';'));
  const bad = validateFlat({ ...flat([C('I', 'integrator', { y: 'y' }, { layout: 'reset-pause' })]), nets: [{ id: 'y' }] });
  assert.ok(bad.errors.some((e) => /I\.u/.test(e)), 'u aberta continua erro');
});
