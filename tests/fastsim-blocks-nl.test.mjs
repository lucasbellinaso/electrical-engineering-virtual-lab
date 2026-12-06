// Blocos não lineares de sinal: rate_limiter, deadzone, saturation (vetor, validação), dynamic_saturation, relay, backlash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsbl-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1, dt: 0.01, decimation: 1, ...simulation } });
const run = (m) => runModel(m, {}, { loader });
/** fonte → bloco → probe `y`; `src` = componente(s) de fonte com saída 'u'. */
const chain = (src, type, params, extra = []) => model([...src, C('B', type, { u: 'u', y: 'y' }, params), ...extra, C('P', 'probe', { u: 'y' }, { name: 'y' })]);
const sine = C('S', 'sine', { y: 'u' }, { amp: 2, f: 1, phase: 0, offset: 0 });
const ramp = (slope) => C('R', 'ramp', { y: 'u' }, { slope, t0: 0 });

test('rate_limiter: rampa de subida limitada a rising·dt; descida a falling·dt; y0 inicial', async () => {
  // degrau 0 → 1 em t = 0 com rising = 2 /s, dt = 0,01 → y_k = 0,02 k até 1 (k = 50); depois degrau para −1: desce 0,03 por passo (falling = −3)
  const src = [C('S1', 'step', { y: 'a' }, { t0: 0, before: 0, after: 1 }), C('S2', 'step', { y: 'b' }, { t0: 0.6, before: 0, after: -2 }), C('SM', 'sum', { u1: 'a', u2: 'b', y: 'u' }, { signs: '++' })];
  const r = await run(chain(src, 'rate_limiter', { rising: 2, falling: -3, y0: 0 }));
  const y = r.signals.y;
  assert.equal(y[0], 0);
  for (let k = 1; k <= 50; k++) assert.ok(Math.abs(y[k] - Math.min(1, 0.02 * k)) < 1e-12, `k=${k} ${y[k]}`);
  assert.ok(Math.abs(y[59] - 1) < 1e-12);
  // degrau em t0 = 0,6 (índice 60: fonte já em −1): descida de 0,03 por passo
  assert.ok(Math.abs(y[60] - 0.97) < 1e-12 && Math.abs(y[61] - 0.94) < 1e-12, `${y[60]} ${y[61]}`);
  assert.ok(Math.abs(y[100] - (1 - 0.03 * 41)) < 1e-9, `${y[100]}`);
});

test('rate_limiter: y0 ≠ 0 e vetor (limites por elemento)', async () => {
  const m = model([C('K', 'constant', { y: 'c' }, { value: '[1 -1]' }), C('B', 'rate_limiter', { u: 'c', y: 'y' }, { rising: '[10 1]', falling: '[-10 -1]', y0: '[0 0]' }), C('P', 'probe', { u: 'y' }, { name: 'y' })], { tStop: 0.1 });
  const r = await run(m);
  assert.ok(Math.abs(r.signals.y[0][5] - 0.5) < 1e-12 && Math.abs(r.signals.y[0][10] - 1) < 1e-12);   // 10/s · 0,01 = 0,1 por passo, satura em 1
  assert.ok(Math.abs(r.signals.y[1][5] + 0.05) < 1e-12 && Math.abs(r.signals.y[1][10] + 0.1) < 1e-12);   // 1/s: 0,01 por passo → −0,05 e −0,10
  const r0 = await run(chain([C('K', 'constant', { y: 'u' }, { value: 5 })], 'rate_limiter', { rising: 100, falling: -100, y0: 4.5 }));
  assert.equal(r0.signals.y[0], 4.5); assert.equal(r0.signals.y[1], 5);   // salto de 0,5 < 1 por passo
});

test('deadzone: y = 0 dentro de [start, end], u − end acima, u − start abaixo', async () => {
  const r = await run(chain([ramp(2)], 'deadzone', { start: -0.5, end: 0.8 }));
  for (const k of [0, 10, 30, 40, 50, 80, 100]) {
    const u = 2 * r.t[k], want = u > 0.8 ? u - 0.8 : u < -0.5 ? u + 0.5 : 0;
    assert.ok(Math.abs(r.signals.y[k] - want) < 1e-12, `k=${k}`);
  }
  const rn = await run(chain([C('S', 'sine', { y: 'u' }, { amp: 1, f: 1, phase: 0, offset: -1.2 })], 'deadzone', { start: -0.5, end: 0.8 }));
  assert.ok(Math.abs(Math.min(...rn.signals.y) - (-2.2 + 0.5)) < 1e-3, `${Math.min(...rn.signals.y)}`);
  await assert.rejects(run(chain([ramp(1)], 'deadzone', { start: 1, end: 0 })), /start <= end/);
});

test('saturation: vetor, limites por elemento e validação lower < upper', async () => {
  const m = model([C('K', 'constant', { y: 'c' }, { value: '[-3 0.5 3]' }), C('B', 'saturation', { u: 'c', y: 'y' }, { lower: '[-1 -2 0]', upper: '[1 2 2]' }), C('P', 'probe', { u: 'y' }, { name: 'y' })], { tStop: 0.02 });
  const r = await run(m);
  assert.deepEqual(r.signals.y.map((a) => a[0]), [-1, 0.5, 2]);
  await assert.rejects(run(chain([ramp(1)], 'saturation', { lower: 1, upper: -1 })), /lower < upper/);
  await assert.rejects(run(model([C('K', 'constant', { y: 'c' }, { value: '[1 2 3]' }), C('B', 'saturation', { u: 'c', y: 'y' }, { lower: '[0 0]', upper: 1 }), C('P', 'probe', { u: 'y' }, { name: 'y' })])), /escalar ou ter 3/);
});

test('dynamic_saturation: limites vindos de sinais (y = min(max(u, lo), up))', async () => {
  const m = model([sine, C('UP', 'constant', { y: 'up' }, { value: 1.5 }), C('LO', 'ramp', { y: 'lo' }, { slope: -1, t0: 0 }),
    C('B', 'dynamic_saturation', { u: 'u', up: 'up', lo: 'lo', y: 'y' }), C('P', 'probe', { u: 'y' }, { name: 'y' }), C('PU', 'probe', { u: 'u' }, { name: 'u' })]);
  const r = await run(m);
  for (let k = 0; k <= 100; k += 7) assert.ok(Math.abs(r.signals.y[k] - Math.min(Math.max(r.signals.u[k], -r.t[k]), 1.5)) < 1e-12);
  assert.ok(Math.max(...r.signals.y) <= 1.5 + 1e-12 && Math.max(...r.signals.y) > 1.49);
});

test('relay: histerese on/off com valores de saída', async () => {
  // seno 2 sen(2π t): liga em u >= 0,5 (yon = 10), desliga em u <= −0,5 (yoff = −10): comuta em t = asin(0,25)/(2π) e 0,5 + asin(0,25)/(2π)
  const r = await run(chain([sine], 'relay', { on: 0.5, off: -0.5, yon: 10, yoff: -10, y0: -10 }));
  const t1 = Math.asin(0.25) / (2 * Math.PI), t2 = 0.5 + t1;
  for (let k = 0; k <= 100; k++) {
    const t = r.t[k], u = 2 * Math.sin(2 * Math.PI * t);
    // máquina de estados esperada com os mesmos limiares (referência independente simples)
    const want = t < t1 - 1e-9 ? -10 : t < t2 - 1e-9 ? (u >= 0.5 || t > t1 ? 10 : -10) : -10;
    if (Math.abs(t - t1) > 0.011 && Math.abs(t - t2) > 0.011) assert.equal(r.signals.y[k], want, `k=${k}`);
  }
  assert.equal(r.signals.y[20], 10); assert.equal(r.signals.y[35], 10); assert.equal(r.signals.y[75], -10);
  // dentro da banda mantém o estado: entrada 0 com y0 = yon fica ligada
  const rb = await run(chain([C('K', 'constant', { y: 'u' }, { value: 0 })], 'relay', { on: 0.5, off: -0.5, yon: 1, yoff: 0, y0: 1 }));
  assert.ok(rb.signals.y.every((v) => v === 1));
  await assert.rejects(run(chain([ramp(1)], 'relay', { on: -1, off: 1 })), /off <= on/);
});

test('backlash: folga de largura w; segue a entrada com defasagem w/2', async () => {
  const w = 0.4, r = await run(chain([sine], 'backlash', { width: w, y0: 0 }));
  // referência passo a passo (u_k = 2 sen(2π t_k))
  let y = 0;
  for (let k = 0; k <= 100; k++) {
    const u = 2 * Math.sin(2 * Math.PI * r.t[k]);
    y = u > y + w / 2 ? u - w / 2 : u < y - w / 2 ? u + w / 2 : y;
    assert.ok(Math.abs(r.signals.y[k] - y) < 1e-12, `k=${k}`);
  }
  assert.ok(Math.abs(Math.max(...r.signals.y) - (2 - w / 2)) < 2e-2);   // pico 2 − w/2
  const rz = await run(chain([sine], 'backlash', { width: 0, y0: 0 }));
  assert.ok(rz.signals.y.every((v, k) => Math.abs(v - 2 * Math.sin(2 * Math.PI * rz.t[k])) < 1e-12), 'w = 0 é identidade');
});
