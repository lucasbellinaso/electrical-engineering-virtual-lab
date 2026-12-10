import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { simulate } from '../assets/js/fastsim/engine.js';
import { DEFAULT_SIM } from '../assets/js/fastsim/model.js';
import { createNetwork } from '../assets/js/fastsim/network.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsd-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { decimation: 1, ...simulation }, ...extra });

test('somente mecânica (sem rede elétrica): inércia + atrito + torque constante', async () => {
  const J = 0.01, B = 0.001, T = 1, dt = 1e-5, mechDecimation = 10;
  const r = await runModel(model([
    C('K', 'constant', { y: 'um' }, { value: T }),
    C('TQ', 'torque_source', { p: '0', n: 'w', u: 'um' }, { gain: 1 }),
    C('J', 'inertia', { p: 'w' }, { J }),
    C('F', 'friction', { p: 'w', n: '0' }, { B }),
    C('MG', 'mech_ground', { p: '0' }),
    C('SP', 'speed_sensor', { p: 'w', w: 'x' }),
  ], { tStop: 2, dt, mechDecimation }), {}, { loader });
  assert.equal(r.t.length, 200001);
  const w = r.signals.SP, tau = J / B;
  let checked = 0;
  for (let k = mechDecimation; k < w.length; k += 2000) {
    const wa = (T / B) * (1 - Math.exp(-r.t[k] / tau));
    assert.ok(Math.abs(w[k] - wa) <= 1e-6 * wa, `k=${k} w=${w[k]} analítico=${wa}`);
    checked++;
  }
  assert.ok(checked >= 10);
  assert.ok(Math.abs(w.at(-1) - (T / B) * (1 - Math.exp(-r.t.at(-1) / tau))) <= 1e-6 * (T / B));
});

test('somente térmica (sem rede elétrica): RC com heat_source (constant) → P = gain·u', async () => {
  const R = 2, Cth = 0.002, P = 10, T0 = 5, dt = 1e-5, thermalDecimation = 10, tStop = 0.02;
  const r = await runModel(model([
    C('K', 'constant', { y: 'pu' }, { value: P }),
    C('HS', 'heat_source', { p: 'a', n: '0', u: 'pu' }, { gain: 1 }),
    C('RT', 'thermal_resistor', { p: 'a', n: '0' }, { R }),
    C('CT', 'thermal_capacitor', { p: 'a' }, { C: Cth, T0 }),
    C('TG', 'thermal_ground', { p: '0' }),
    C('TS', 'temp_sensor', { p: 'a', T: 'x' }),
  ], { tStop, dt, thermalDecimation }), {}, { loader });
  const tau = R * Cth, Tinf = P * R;   // sem caminho para ambiente: T(∞) = P·R (referência 0)
  assert.equal(r.t.length, Math.round(tStop / dt) + 1);
  const T = r.signals.TS;
  let checked = 0;
  for (let k = thermalDecimation; k < r.t.length; k += 200) {
    const Ta = Tinf + (T0 - Tinf) * Math.exp(-r.t[k] / tau);
    assert.ok(Math.abs(T[k] - Ta) <= 1e-6 * Tinf, `k=${k} T=${T[k]} analítico=${Ta}`);
    checked++;
  }
  assert.ok(checked >= 10);
});
