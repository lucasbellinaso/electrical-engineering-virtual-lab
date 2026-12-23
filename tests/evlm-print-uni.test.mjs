// Etapa U5 (print simples): um desenho no perfil unifilar é escrito em EVLM com as portas de grupo (`S=bus`, `view=uni`) e os pinos convencionais sobre
// um condutor como `bus.A`; o texto compila e dá a mesma resposta do desenho. Os blocos Agrupar/Separar (visuais) são linhas da seção `wires`: ver evlm-uni-roundtrip.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry(), dir = mkdtempSync(join(tmpdir(), 'eevl-pr-uni-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const SIM = {tStop: 0.05, dt: 2e-5, decimation: 1};
const parts = () => [
  C('VS', 'vsine3p', {S: 'B1', Sn: '0'}, {Vpk: '311', f: '60', view: 'uni'}),
  C('RL', 'resistor3ph', {P: 'B1'}, {input: 'element', R: '10', view: 'uni'}),
  C('SX', 'demux', {u: 'B1', y1: 'xa', y2: 'xb', y3: 'xc'}, {n: 3, as: 'bundle', conductors: 'ABC'}),
  ...['a', 'b', 'c'].flatMap((k) => [C('VM' + k, 'voltmeter', {p: 'x' + k, v: 'v' + k}, {output: true}), C('PR' + k, 'probe', {u: 'v' + k}, {name: 'v' + k})]),
];
const model = () => ({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, parts()), simulation: SIM});

test('o texto escreve o perfil unifilar: view, porta de grupo e pinos sobre condutor', () => {
  const {text} = printEvlmModel(model());
  assert.match(text, /VS = vsine3p\([^)]*view=uni/);
  assert.match(text, /RL = resistor3ph\([^)]*view=uni/);
  const group = /VS = vsine3p\(S=(\w+)/.exec(text)?.[1];
  assert.ok(group, 'porta S escrita pela rede de grupo');
  for (const k of ['A', 'B', 'C']) assert.match(text, new RegExp(`p=${group}\\.${k}\\b`), `voltímetro no condutor ${k}`);
});

test('o texto compila e simula igual ao desenho', async () => {
  const {text} = printEvlmModel(model()), c = compileEvlm(text, {engine: FASTSIM_ENGINE});
  assert.ok(c.model, JSON.stringify(c.errors ?? c.diagnostics ?? {}).slice(0, 300));
  const a = await runModel(model(), {}, {loader}), b = await runModel(c.model, {}, {loader});
  for (const s of ['va', 'vb', 'vc']) {
    const x = a.signals[s], y = b.signals[s];
    assert.ok(x && y && x.length === y.length, `${s}: mesmas amostras`);
    let peak = 0, err = 0; for (let i = 0; i < x.length; i++) { peak = Math.max(peak, Math.abs(x[i])); err = Math.max(err, Math.abs(x[i] - y[i])); }
    assert.ok(peak > 100 && err <= 1e-9 * peak, `${s}: erro ${err} (pico ${peak})`);
  }
});

test('o desenho convencional continua escrito como antes (sem view nem pinos de grupo)', () => {
  const conv = [C('VS', 'vsine3p', {a: 'ga', b: 'gb', c: 'gc'}, {Vpk: '311', f: '60'}), C('RL', 'resistor3ph', {a: 'ga', b: 'gb', c: 'gc'}, {input: 'element', R: '10'})];
  const {text} = printEvlmModel({format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, conv), simulation: SIM});
  assert.doesNotMatch(text, /view=|\.A\b/);
});

test('dois grupos que dividem só a fase A (Separar nos dois): o texto cai nos pinos convencionais e o circuito é o mesmo', async () => {
  const two = [
    C('VS', 'vsine3p', {S: 'B1', Sn: '0'}, {Vpk: '311', f: '60', view: 'uni'}),
    C('RL', 'resistor3ph', {P: 'B1'}, {input: 'element', R: '10', view: 'uni'}),
    C('RM', 'resistor3ph', {P: 'B2'}, {input: 'element', R: '20', view: 'uni'}),
    C('S1', 'demux', {u: 'B1', y1: 'xa', y2: 'x1b', y3: 'x1c'}, {n: 3, as: 'bundle', conductors: 'ABC'}),
    C('S2', 'demux', {u: 'B2', y1: 'xa', y2: 'x2b', y3: 'x2c'}, {n: 3, as: 'bundle', conductors: 'ABC'}),
    ...[['xa', 'va'], ['x1b', 'v1b'], ['x2b', 'v2b']].flatMap(([n, s]) => [C('VM' + s, 'voltmeter', {p: n, v: s}, {output: true}), C('PR' + s, 'probe', {u: s}, {name: s})]),
  ];
  const m = {format: 'eevl-fastsim-model', version: 1, diagram: diagramOf(reg, two), simulation: SIM};
  const {text} = printEvlmModel(m);
  assert.doesNotMatch(text, /view=uni/, 'a ligação não cabe nos nomes de grupo: pinos convencionais');
  const c = compileEvlm(text, {engine: FASTSIM_ENGINE});
  assert.ok(c.model, JSON.stringify(c.errors ?? c.diagnostics ?? {}).slice(0, 300));
  const a = await runModel(m, {}, {loader}), b = await runModel(c.model, {}, {loader});
  for (const s of ['va', 'v1b', 'v2b']) {
    const x = a.signals[s], y = b.signals[s];
    let peak = 0, err = 0; for (let i = 0; i < x.length; i++) { peak = Math.max(peak, Math.abs(x[i])); err = Math.max(err, Math.abs(x[i] - y[i])); }
    assert.ok(peak > 50 && err <= 1e-9 * peak, `${s}: erro ${err} (pico ${peak})`);
  }
  // a mesma rede nos dois lados: a fase A do segundo feixe vê a tensão da fonte
  const va = a.signals.va; assert.ok(Math.max(...va.map(Math.abs)) > 300, 'fase A compartilhada na tensão da fonte');
});
