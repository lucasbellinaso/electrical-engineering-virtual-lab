// Bloco discreto delayn (z^-N): atraso de N amostras com fila circular, taxa Ts, símbolo e validação de N.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { valueText, rateReadoutLines } from '../assets/js/editor/domains/fastsim-view.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsdn-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const P = (sig) => C(`P_${sig}`, 'probe', { u: sig }, { name: sig });
const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-5, decimation: 1, ...simulation }, });
const run = (m) => runModel(m, {}, { loader });

test('delayn: y[n] = u[n-N], as N primeiras amostras valem x0; N = 1 coincide com delay', async () => {
  const dt = 1e-5, Ts = 2 * dt;
  for (const N of [1, 2, 5]) {
    const r = await run(model([C('R', 'ramp', { y: 'u' }, { slope: 1 / dt }), C('D', 'delayn', { u: 'u', y: 'y' }, { Ts, N, x0: -7 }),
      C('U', 'delay', { u: 'u', y: 'z' }, { Ts, x0: -7 }), P('y'), P('z'), P('u')], { tStop: 40 * dt, dt }));
    const y = r.signals.y;
    assert.ok(y.length > N + 3);
    for (let n = 0; n < y.length; n++) assert.ok(Math.abs(y[n] - (n < N ? -7 : 2 * (n - N))) < 1e-9, `N=${N} n=${n}: ${y[n]}`);   // u[n] = k = 2n (rampa em passos)
    if (N === 1) assert.deepEqual(Array.from(y), Array.from(r.signals.z));
  }
});

test('delayn: taxa de saída Ts e N inválido', async () => {
  const dt = 1e-5, Ts = 3 * dt;
  const r = await run(model([C('R', 'ramp', { y: 'u' }, { slope: 1 }), C('D', 'delayn', { u: 'u', y: 'y' }, { Ts, N: 4 }), P('y')], { tStop: 30 * dt, dt }));
  assert.deepEqual(r.rates.y, { Ts, offset: 0 });
  for (const N of [0, 2.5, -1]) await assert.rejects(run(model([C('R', 'ramp', { y: 'u' }, { slope: 1 }), C('D', 'delayn', { u: 'u', y: 'y' }, { Ts, N }), P('y')], { dt })), /N deve ser inteiro/);
});

test('delayn: vetor com x0 vetorial e leitura de fs/ωs no desenho', async () => {
  const dt = 1e-5, Ts = 2 * dt;
  const r = await run(model([C('A', 'constant', { y: 'a' }, { value: 1 }), C('B', 'ramp', { y: 'b' }, { slope: 1 / dt }), C('M', 'mux', { u1: 'a', u2: 'b', y: 'v' }),
    C('D', 'delayn', { u: 'v', y: 'y' }, { Ts, N: 2, x0: '[5 6]' }), P('y')], { tStop: 20 * dt, dt }));
  const y = r.signals.y;   // um vetor de amostras por elemento: elemento 0 = constante 1, elemento 1 = rampa
  assert.deepEqual([y[0][0], y[0][1], y[0][2], y[1][0], y[1][1]], [5, 5, 1, 6, 6]);
  assert.ok(Math.abs(y[1][2] - 0) < 1e-9 && Math.abs(y[1][3] - 2) < 1e-9);
  const c = { type: 'delayn', params: { Ts: '1e-4', N: '3' } };
  assert.match(valueText(c), /N = 3/);
  assert.deepEqual(rateReadoutLines(c), ['fₛ = 10000 Hz', 'ωₛ = 62832 rad/s']);
});
