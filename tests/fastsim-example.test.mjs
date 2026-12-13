import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { validateModel } from '../assets/js/fastsim/model.js';
import { createRegistry, fromJSON, computeNets } from '../assets/js/editor/document.js';
import { fastsimDomain } from '../assets/js/editor/domains/fastsim.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsex-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const load = () => JSON.parse(readFileSync(new URL('../experiments/fast-sim/examples/inverter-motor.json', import.meta.url), 'utf8'));
const last = (a) => a[a.length - 1];

test('exemplo inverter-motor: diagrama do editor válido e conectividade', () => {
  const m = load();
  const reg = createRegistry([fastsimDomain]);
  const { state } = fromJSON(m.diagram, reg);
  assert.ok(state.components.length > 30 && state.wires.length > 50);
  assert.ok(computeNets(state, reg).length > 30);
  const chk = validateModel(m);
  assert.ok(chk.ok, chk.errors.join('; '));
});

test('exemplo inverter-motor: simulação curta (0,15 s) acelera o motor sob FOC', async () => {
  const m = load();
  m.simulation.tStop = 0.15;
  const log = [];
  const r = await runModel(m, {}, { loader, onLog: (x) => log.push(x) });
  const rpm = 60 / (2 * Math.PI), wm = r.signals.SPS1, wref = r.signals.wref;
  assert.ok(last(wm) * rpm > 200, `rpm=${last(wm) * rpm}`);
  assert.ok(Math.abs(last(wm) - last(wref)) < 0.05 * last(wref) + 1, 'segue a rampa');
  let imax = 0;
  for (const k of ['AM1', 'AM2', 'AM3']) for (const v of r.signals[k]) { assert.ok(Number.isFinite(v)); imax = Math.max(imax, Math.abs(v)); }
  assert.ok(imax < 15, `imax=${imax}`);
  assert.ok(last(r.signals['Q1.Tj']) > 40 && last(r.signals.Ths) >= 40);
  assert.ok(r.signals['M1.Te'].some((v) => v > 3));
  assert.ok(r.figures.length === 1 && log.join('\n').includes('Kp'));
  assert.equal(r.stats.scriptCalls, 1501);
});

test('exemplo inverter-motor: JSON em dia com o gerador (scripts/build-fastsim-examples.mjs)', async () => {
  const { EXAMPLES } = await import('../scripts/build-fastsim-examples.mjs');
  assert.deepEqual(EXAMPLES['inverter-motor']().model, load());
});

test('induction motor: predictive coupling improves phase currents against a finer step', async () => {
  const run = async (us, coupling) => {
    const m = load();
    m.scripts.post = '';
    Object.assign(m.simulation, { tStop: 0.1, dt: us * 1e-6, switchingEvents: true, decimation: 10 / us,
      mechDecimation: 20 / us, thermalDecimation: 1000 / us });
    if (coupling) m.simulation.physicalCoupling = coupling;
    return runModel(m, {}, { loader });
  };
  const fine = await run(1), legacy = await run(10), explicit = await run(10, 'explicit'), predictive = await run(10, 'predictive');
  let error = 0, original = 0;
  for (const id of ['AM1', 'AM2', 'AM3']) {
    assert.deepEqual(legacy.signals[id], explicit.signals[id]);
    assert.equal(predictive.t.length, fine.t.length);
    for (let i = 0; i < fine.t.length; i++) {
      assert.ok(Math.abs(fine.t[i] - predictive.t[i]) < 1e-12);
      error += (predictive.signals[id][i] - fine.signals[id][i]) ** 2;
      original += (explicit.signals[id][i] - fine.signals[id][i]) ** 2;
    }
  }
  assert.ok(error < original, JSON.stringify({ error, original }));
  assert.equal(predictive.stats.scriptCalls, legacy.stats.scriptCalls);
});

test('PWM event grid: automatic presets follow dead time, manual settings survive', async () => {
  for (const [us, auto, events, expected] of [[1,true,true,64], [5,true,true,128], [10,true,true,256],
    [20,true,true,256], [10,false,true,100], [10,true,false,0]]) {
    const m = load();
    m.scripts.post = '';
    Object.assign(m.simulation, { tStop: 0.002, dt: us * 1e-6, autoEventQuant: auto, switchingEvents: events, eventQuant: 0.01 });
    const r = await runModel(m, {}, { loader });
    assert.equal(r.stats.eventDivisions, expected);
  }
});
