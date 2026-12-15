// Desenrolar ângulo (`unwrap`) e integrador com pausa e volta interna (layout `wrap-pause`), para PLLs (docs/FAST-SIM.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { fastsimDomain, FASTSIM_CATEGORIES } from '../assets/js/editor/domains/fastsim.js';
import { portSpecs } from '../assets/js/fastsim/model.js';
import { BLOCKS, wrapInto } from '../assets/js/fastsim/blocks.js';
import { C, makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-unw-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const probe = (n) => C(`P_${n}`, 'probe', { u: n }, { name: n });
const run = (comps, sim = {}) => runModel({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components: comps }, simulation: { tStop: 1, dt: 0.001, decimation: 1, ...sim } }, {}, { loader });
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
const Y = (d, n = 'y') => Array.from(d.signals[n]);

test('paleta: Enrolar / desenrolar ângulo em Matemática, com uma entrada e uma saída', () => {
  assert.ok(FASTSIM_CATEGORIES.find((c) => c.id === 'math').types.includes('unwrap'));
  assert.deepEqual(fastsimDomain.types.unwrap.ports.map((p) => p.id), ['u', 'y']);
});

test('unwrap: ângulo que volta a −π..π (rampa de 2 rad/s por 4 s) sai contínuo e igual à rampa', async () => {
  const d = await run([C('R', 'ramp', { y: 'r' }, { slope: 2 }),
    C('W', 'expression', { u1: 'r', y1: 'w' }, { expr: 'atan2(sin(x1), cos(x1))' }), C('U', 'unwrap', { u: 'w', y: 'y' }, {}), probe('w'), probe('y')], { tStop: 4, dt: 1e-3 });
  const w = Y(d, 'w'), y = Y(d), t = Array.from(d.t);
  assert.ok(Math.min(...w) >= -Math.PI - 1e-9 && Math.max(...w) <= Math.PI + 1e-9, 'a entrada fica em uma volta');
  y.forEach((v, k) => near(v, 2 * t[k], 1e-6, `k=${k}`));
});

test('unwrap: período em graus, descida (sentido negativo) e a primeira amostra passa sem mudança', async () => {
  const d = await run([C('R', 'ramp', { y: 'r' }, { slope: -500 }), C('W', 'expression', { u1: 'r', y1: 'w' }, { expr: 'mod(x1 + 180, 360) - 180' }),
    C('U', 'unwrap', { u: 'w', y: 'y' }, { period: '360' }), probe('y')], { tStop: 2, dt: 1e-3 });
  const y = Y(d), t = Array.from(d.t);
  near(y[0], 0, 1e-12, 'primeira amostra'); y.forEach((v, k) => near(v, -500 * t[k], 1e-6, `k=${k}`));
});

test('unwrap: período inválido é erro de modelo', async () => {
  await assert.rejects(run([C('K', 'constant', { y: 'k' }, { value: 1 }), C('U', 'unwrap', { u: 'k', y: 'y' }, { period: '0' }), probe('y')]), /period/);
});

test('wrapInto: módulo em [lo, hi) para qualquer sinal', () => {
  near(wrapInto(7, 0, 2 * Math.PI), 7 - 2 * Math.PI, 1e-12); near(wrapInto(-0.5, 0, 2 * Math.PI), 2 * Math.PI - 0.5, 1e-12); near(wrapInto(3, -Math.PI, Math.PI), 3, 1e-12);
  assert.equal(wrapInto(2 * Math.PI, 0, 2 * Math.PI), 0);
});

test('integrador wrap-pause: portas u e h; velocidade → ângulo que volta em 2π; pausa segura', async () => {
  assert.deepEqual(portSpecs('integrator', { layout: 'wrap-pause' }).map((p) => p.id), ['u', 'h', 'y']);
  assert.deepEqual(fastsimDomain.types.integrator.ports({ layout: 'wrap-pause' }).map((p) => p.id), ['u', 'h', 'y']);
  for (const [method, tol] of [['euler', 0.02], ['tustin', 1e-6], ['rk4', 1e-6]]) {
    const d = await run([C('W', 'constant', { y: 'w' }, { value: 2 * Math.PI * 3 }), C('H', 'step', { y: 'hold' }, { t0: 0.5, before: 0, after: 0 }),
      C('I', 'integrator', { u: 'w', h: 'hold', y: 'y' }, { layout: 'wrap-pause' }), probe('y')], { tStop: 1, dt: 1e-4, integration: method });
    const y = Y(d), t = Array.from(d.t);
    assert.ok(Math.min(...y) >= -Math.PI && Math.max(...y) < Math.PI, `${method}: dentro de [−π, π)`);
    y.forEach((v, k) => { const ref = wrapInto(2 * Math.PI * 3 * t[k], -Math.PI, Math.PI); if (Math.abs(v - ref) < Math.PI) near(v, ref, tol, `${method} t=${t[k]}`); });
  }
  // pausa: segura o valor (ângulo parado) enquanto o comando é ≠ 0
  const d = await run([C('W', 'constant', { y: 'w' }, { value: 1 }), C('H', 'step', { y: 'hold' }, { t0: 2, before: 0, after: 1 }),
    C('I', 'integrator', { u: 'w', h: 'hold', y: 'y' }, { layout: 'wrap-pause', lower: '-pi', upper: 'pi' }), probe('y')], { tStop: 4, dt: 1e-3, integration: 'euler' });
  const y = Y(d), t = Array.from(d.t), at = (tt) => y[t.findIndex((x) => Math.abs(x - tt) < 1e-9)];
  near(at(2.5), at(3.5), 1e-9, 'pausado'); near(at(1.9), wrapInto(1.9, -Math.PI, Math.PI), 0.01, 'limites escolhidos (−π, π)');
  assert.ok(Math.min(...y) >= -Math.PI && Math.max(...y) < Math.PI);
});

test('dintegrator wrap-pause (discreto): ângulo acumulado por amostra também volta em [−π, π)', async () => {
  const d = await run([C('W', 'constant', { y: 'w' }, { value: 10 }), C('H', 'constant', { y: 'hold' }, { value: 0 }),
    C('I', 'integrator', { u: 'w', h: 'hold', y: 'y' }, { domain: 'discrete', Ts: 0.01, imethod: 'forward', layout: 'wrap-pause' }), probe('y')], { tStop: 1, dt: 0.01 });
  const y = Y(d); assert.ok(Math.min(...y) >= -Math.PI && Math.max(...y) < Math.PI); assert.ok(y.some((v, k) => k && v < y[k - 1]), 'volta a −π ao passar de π');
});

test('integrador wrap-pause com sinal complexo: erro claro', () => {
  assert.throws(() => BLOCKS.integrator.init({ layout: 'wrap-pause' }, { id: 'I', outW: [1], outT: ['complex'], dt: 1e-3 }), /complexos/);
});

test('unwrap com mode wrap (enrolar): ângulo contínuo → −π..π; em graus −180..180; é o inverso do desenrolar', async () => {
  const d = await run([C('R', 'ramp', { y: 'r' }, { slope: 2 }), C('W', 'unwrap', { u: 'r', y: 'y' }, { mode: 'wrap' }), C('U', 'unwrap', { u: 'y', y: 'z' }, {}), probe('y'), probe('z')], { tStop: 6, dt: 1e-3 });
  const y = Y(d), z = Y(d, 'z'), t = Array.from(d.t);
  assert.ok(Math.min(...y) >= -Math.PI - 1e-12 && Math.max(...y) < Math.PI + 1e-12, 'dentro de [−π, π)');
  y.forEach((v, k) => near(v, wrapInto(2 * t[k], -Math.PI, Math.PI), 1e-9, `k=${k}`));
  z.forEach((v, k) => near(v, 2 * t[k], 1e-6, `enrolar e desenrolar voltam à rampa k=${k}`));
  const g = await run([C('R', 'ramp', { y: 'r' }, { slope: 500 }), C('W', 'unwrap', { u: 'r', y: 'y' }, { mode: 'wrap', period: '360' }), probe('y')], { tStop: 2 });
  assert.ok(Math.min(...Y(g)) >= -180 && Math.max(...Y(g)) < 180);
});
test('mode do bloco unwrap: padrão desenrolar (arquivos da versão anterior); duas opções por ícone no inspetor', () => {
  const spec = fastsimDomain.types.unwrap.params.mode;
  assert.deepEqual([...spec.options], ['unwrap', 'wrap']); assert.equal(spec.default, 'unwrap');
});

test('integrador: escolher wrap-pause põe lower/upper em -pi/pi (e desfaz se não foram editados)', async () => {
  const d = fastsimDomain.types.integrator;
  assert.deepEqual(d.derive({ layout: 'wrap-pause', lower: '-inf', upper: 'inf' }, 'layout').set, { lower: '-pi', upper: 'pi' });
  assert.deepEqual(d.derive({ layout: 'wrap-pause', lower: '0', upper: '2*pi' }, 'layout'), {});
  assert.deepEqual(d.derive({ layout: 'normal', lower: '-pi', upper: 'pi' }, 'layout').set, { lower: '-inf', upper: 'inf' });
});
