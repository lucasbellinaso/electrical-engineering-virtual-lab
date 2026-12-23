// Exemplo "Alimentador de distribuição com ramais monofásico e bifásico" (experiments/fast-sim/examples/distribution-feeder.evlm, docs/SEP-LATERALS.md): texto válido, fluxo da região por fase, balanço de
// potência e o mesmo desenho no tempo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';
import {makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-feeder-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const text = readFileSync(new URL('../experiments/fast-sim/examples/distribution-feeder.evlm', import.meta.url), 'utf8'), {view} = createEvlmDocument(text), model = view.model, region = regionsOfState(model.diagram).regions[0];
const solve = async (o = {}) => solveRegionFlow(await resolveComponents(model, {}, {loader}), {...region, ...o});
const at = (r, pin) => r.buses.find((b) => b.pins.includes(pin)).phases;

test('o exemplo está registrado, com título nos três idiomas, e o texto não tem avisos', () => {
  assert.ok(EXAMPLES.some((e) => e.id === 'distribution-feeder' && e.format === 'text'));
  const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8'));
  for (const l of ['pt-BR', 'en', 'es']) assert.ok(loc[l]['example.name.distribution-feeder'], l);
  assert.deepEqual(view.problems, {syntax: [], validation: [], engine: []});
});

test('fluxo: só as fases dos ramais, quedas no sentido da carga, balanço de potência, e Newton igual à varredura e a 012', async () => {
  const r = await solve(); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(r.diagnostics, []);
  assert.deepEqual([at(r, 'LA.a2'), at(r, 'LBC.b2'), at(r, 'TR1.a')].map((p) => p.map(Boolean)), [[true, false, false], [false, true, true], [true, false, false]]);
  assert.ok(at(r, 'EQ1.a')[0].V > at(r, 'LT1.a2')[0].V && at(r, 'LT1.a2')[0].V > at(r, 'LA.a2')[0].V);
  const {source, load, loss} = r.totals; near(load.P / (1.5e6 + 250e3 + 400e3 + 60e3), 1, 1e-9); near(load.Q / (5e5 + 90e3 + 150e3 + 25e3), 1, 1e-9);
  for (const k of ['P', 'Q']) near((source[k] - load[k] - loss[k]) / source.P, 0, 1e-7, k);
  for (const o of [{solver: {method: 'sweep'}}, {representation: '012'}]) {
    const s = await solve(o); assert.ok(s.ok, JSON.stringify(s.diagnostics));
    for (const pin of ['LT1.a2', 'LA.a2', 'LBC.b2', 'TR1.a']) at(s, pin).forEach((p, k) => (p === null ? assert.equal(at(r, pin)[k], null) : near(p.V / at(r, pin)[k].V, 1, 1e-7, pin)));
  }
});

test('no tempo, o mesmo desenho chega às tensões do fluxo', async () => {
  const r = await solve(), {t, signals} = await runModel(model, {}, {loader}), n = Math.round(3 / 60 / (t[1] - t[0]));
  const rms = (name) => Math.sqrt(signals[name].slice(-n).reduce((s, x) => s + x * x, 0) / n);
  near(rms('vA_ramal') / at(r, 'LA.a2')[0].V, 1, 3e-3); near(rms('vA_BT') / at(r, 'TR1.a')[0].V, 1, 3e-3);
});
