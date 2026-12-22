// Etapa C3 (parte 3): carga/gerador de potência constante trifásico (cpl_ac3) no perfil unifilar: porta S (b.e#ABC) no lugar de a, b, c; entradas de sinal (theta, P, Q, FP) intactas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {componentPorts} from '../assets/js/editor/document.js';
import {compileMap} from '../assets/js/editor/port-profile.js';
import {C, makeLoader} from './helpers/harness.mjs';
import {diagramOf} from './helpers/diagram-builder.mjs';

const reg = createFastSimRegistry();
const dir = mkdtempSync(join(tmpdir(), 'eevl-c3c-'));
const loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const ids = (params) => componentPorts(reg, {type: 'cpl_ac3', params}).map((p) => p.id).sort();

test('portas: convencional intacto; unifilar tem S (b.e#ABC) e as entradas de sinal', () => {
  assert.deepEqual(ids({}), ['a', 'b', 'c', 'theta']);
  assert.deepEqual(ids({view: 'uni'}), ['S', 'theta']);
  assert.deepEqual(ids({view: 'uni', pqmode: 'pq', extP: 'true', extQ: 'true'}), ['P', 'Q', 'S', 'theta']);
  const s = componentPorts(reg, {type: 'cpl_ac3', params: {view: 'uni'}}).find((p) => p.id === 'S');
  assert.deepEqual([s.kind, s.domain], ['bundle', 'b.e#ABC']);
  assert.deepEqual(compileMap('cpl_ac3', {view: 'uni'}, 'S'), {conductors: {A: 'a', B: 'b', C: 'c'}});
});

const WT = 2 * Math.PI * 60, DT = 2e-5;
function circuit(uni, cp) {
  const parts = [C('VS', 'vsine3', {a: 'sa', b: 'sb', c: 'sc', n: '0'}, {Vll: '380', f: '60', phase: '90'}),
    ...['a', 'b', 'c'].flatMap((k) => [C('R' + k, 'resistor', {p: 's' + k, n: 'm' + k}, {R: '0.05'}), C('AM' + k, 'ammeter', {p: 'm' + k, n: 't' + k, i: 'i' + k}, {output: true})]),
    C('TH', 'ramp', {y: 'th'}, {slope: String(WT), t0: '0'})];
  if (uni) parts.push(C('JM', 'mux', {u1: 'ta', u2: 'tb', u3: 'tc', y: 'BT'}, {n: 3, as: 'bundle', conductors: 'ABC'}), C('CP', 'cpl_ac3', {S: 'BT', theta: 'th'}, {...cp, view: 'uni'}));
  else parts.push(C('CP', 'cpl_ac3', {a: 'ta', b: 'tb', c: 'tc', theta: 'th'}, cp));
  parts.push(...['ia', 'ib', 'ic'].map((s) => C('PR' + s, 'probe', {u: s}, {name: s})));
  return parts;
}
const run = (d) => runModel({format: 'eevl-fastsim-model', version: 1, diagram: d, simulation: {tStop: 0.06, dt: DT, decimation: 1}}, {}, {loader});
test('cpl_ac3: resposta da carga de potência constante no perfil unifilar igual à do convencional', async () => {
  const cp = {pdir: 'load', pqmode: 'pq', P: '3000', Q: '1000', Imax: '30', Vmin: '10', pqform: 'aligned', priority: 'P', f: '60', Slim: '0'};
  const a = await run(diagramOf(reg, circuit(false, cp))), b = await run(diagramOf(reg, circuit(true, cp)));
  const F = Math.max(...a.signals.ia.map(Math.abs));
  assert.ok(F > 1, `F=${F}`);
  for (const n of ['ia', 'ib', 'ic']) for (let k = 0; k < a.signals[n].length; k++) assert.ok(Math.abs(a.signals[n][k] - b.signals[n][k]) <= 1e-12 * F + 1e-9 * Math.abs(a.signals[n][k]), `${n}[${k}]`);
});
