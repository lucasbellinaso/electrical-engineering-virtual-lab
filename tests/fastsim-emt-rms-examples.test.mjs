// Exemplos irmãos "Máquina síncrona, rede forte e falta" (EMT e RMS): registro, textos nas três línguas, arquivos iguais ao gerador e partida no mesmo ponto de operação.
// A comparação das curvas está em scripts/emt-vs-rms/ e docs/SEP-EMT-VS-RMS.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {runModel, resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {regionsOfState} from '../assets/js/editor/region-component.js';
import {rmsRunResult} from '../assets/js/fastsim/sep-rms-result.js';
import {EXAMPLES} from '../experiments/fast-sim/examples.js';
import {makeLoader} from './helpers/harness.mjs';

const ids = ['maquina-rede-falta-emt', 'maquina-rede-falta-rms'];
const load = (id) => createEvlmDocument(readFileSync(new URL(`../experiments/fast-sim/examples/${id}.evlm`, import.meta.url), 'utf8'));
const loc = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8')), loader = makeLoader(mkdtempSync(join(tmpdir(), 'emtrms-')));

test('registrados no menu, com nome nas três línguas e página de entrada', () => {
  for (const id of ids) {
    assert.ok(EXAMPLES.some((e) => e.id === id && e.format === 'text'), id);
    for (const l of ['pt-BR', 'en', 'es']) assert.ok(loc[l]['example.name.' + id], `${id} ${l}`);
    assert.match(readFileSync(new URL(`../experiments/fast-sim/examples/${id}/index.html`, import.meta.url), 'utf8'), new RegExp('example=' + id));
  }
});

test('os arquivos são os que o gerador produz e abrem sem problemas', () => {
  const r = spawnSync(process.execPath, [new URL('../scripts/build-emt-rms-examples.mjs', import.meta.url).pathname, '--check'], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const id of ids) { const {view} = load(id); assert.deepEqual([...view.problems.syntax, ...view.problems.validation, ...view.problems.engine], [], id); }
});

test('o mesmo circuito nos dois modos: a região muda de modo, a descrição aponta para o irmão, a máquina é típica (Xq = Xd)', async () => {
  const regions = ids.map((id) => regionsOfState(load(id).view.model.diagram).regions[0]);
  assert.deepEqual(regions.map((r) => r.mode), ['emt', 'rms']);
  assert.equal(regions[1].analysis, 'rms-dynamics'); assert.equal(regions[1].rms.syncModel, 'transient');
  for (const id of ids) {
    const parts = await resolveComponents(load(id).view.model, {T_abre: -1}, {loader}), comp = (n) => parts.find((c) => c.id === n);
    assert.equal(+comp('M').params.Ld, +comp('M').params.Lq);
    assert.equal(+comp('F1').params.t_on, 0.2); assert.equal(+comp('F1').params.t_off, 0.26);
    const text = readFileSync(new URL(`../experiments/fast-sim/examples/${id}.evlm`, import.meta.url), 'utf8');
    assert.equal(text.split('SEP-EMT-VS-RMS').length - 1, 3, 'a descrição de cada língua cita o documento');   // en, pt_BR e es
    assert.match(text, id.endsWith('emt') ? /RMS phasor/ : /three-phase EMT/);   // e aponta para o irmão
  }
});

test('partem do mesmo ponto: 13,8 kV e 3 MW no terminal, velocidade síncrona', async () => {
  const em = load(ids[0]).view.model, rm = load(ids[1]).view.model;
  const e = await runModel(em, {T_abre: -1}, {loader}), w = e.signals['M.w'], k = e.t.findIndex((t) => t >= 0.15);
  assert.ok(Math.abs(w[k] - 2 * Math.PI * 60 / 2) < 0.01, 'velocidade ' + w[k]);   // 188,5 rad/s mecânicos
  const parts = await resolveComponents(rm, {T_abre: -1}, {loader}), region = regionsOfState(rm.diagram).regions[0];
  const r = solveRegionRms(parts, region, {tStop: 0.5, step: 0.001});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.ok(Math.abs(r.signals['M.Vt'][0] - 13800) < 1 && Math.abs(r.signals['M.Pe'][0] - 3e6) < 5e3, `${r.signals['M.Vt'][0]} V, ${r.signals['M.Pe'][0]} W`);
  const Te = e.signals['M.Te'][k], P = Math.abs(Te) * w[k];   // potência no eixo na EMT, antes da falta
  assert.ok(Math.abs(P - 3e6) < 0.05e6, `EMT ${P} W`);
});

test('os dois irmãos registram M.speed e M.d_delta com os mesmos nomes e unidades, e os valores concordam', async () => {
  const em = load(ids[0]).view.model, rm = load(ids[1]).view.model;
  const e = await runModel(em, {T_abre: -1}, {loader});
  const parts = await resolveComponents(rm, {T_abre: -1}, {loader}), region = regionsOfState(rm.diagram).regions[0];
  const res = solveRegionRms(parts, region, {tStop: 2, step: 0.001}), run = rmsRunResult([res], [region]);
  for (const n of ['M.speed', 'M.d_delta']) assert.ok(e.signals[n] && run.signals[n], n);
  const at = (t, ts, ys) => ys[ts.findIndex((x) => x >= t - 1e-9)];
  let ds = 0, dd = 0, ps = 0, pd = 0;
  for (let t = 0.05; t <= 2; t += 0.05) {
    const a = at(t, e.t, e.signals['M.speed']), b = at(t, run.t, run.signals['M.speed']), c = at(t, e.t, e.signals['M.d_delta']), d = at(t, run.t, run.signals['M.d_delta']);
    ds = Math.max(ds, Math.abs(a - b)); dd = Math.max(dd, Math.abs(c - d)); ps = Math.max(ps, Math.abs(b)); pd = Math.max(pd, Math.abs(d));
  }
  assert.ok(ds < 0.15 * ps, `velocidade: diferença ${ds} para excursão ${ps}`);   // a EMT balança cerca de 7 % mais, e a fase se desloca um pouco
  assert.ok(dd < 0.25 * pd, `d_delta: diferença ${dd} para excursão ${pd}`);
  assert.ok(Math.abs(e.signals['M.speed'][0]) < 1e-3 && e.signals['M.d_delta'][0] === 0 && run.signals['M.d_delta'][0] === 0);
});

test('rmsRunResult: o resultado RMS vira uma execução comum (t, sinais, d_delta pela regra do trapézio)', () => {
  const t = [0, 0.5, 1], speed = [0, 0.01, 0.01], run = rmsRunResult([{ok: true, region: 'R', time: t, signals: {'G.speed': speed, 'G.Vt': [1, 1, 1], lixo: ['a']}}], [{id: 'R', fNom: 50}]);
  assert.deepEqual([...run.t], t); assert.deepEqual(Object.keys(run.signals).sort(), ['G.Vt', 'G.d_delta', 'G.speed']);
  const w0 = 2 * Math.PI * 50, d = run.signals['G.d_delta'];
  assert.ok(Math.abs(d[1] - 0.5 * w0 * 0.01 * 0.5) < 1e-12 && Math.abs(d[2] - (d[1] + w0 * 0.01 * 0.5)) < 1e-12);
  assert.equal(rmsRunResult([{ok: false, region: 'R', time: [], signals: {}}], []), null);
});

test('rmsRunResult: duas regiões com bases de tempo diferentes entram as duas, numa base só, interpoladas linearmente e sem `times` (que significaria sinal discreto)', () => {
  const A = {ok: true, region: 'A', time: [0, 0.5, 1], signals: {'G1.speed': [0, 0.01, 0.01], 'G1.Vt': [1, 1, 1]}};
  const B = {ok: true, region: 'B', time: [0, 1, 2, 3], signals: {'G2.speed': [0, 0.02, 0.02, 0.02], 'G1.Vt': [2, 2, 2, 2]}};
  const run = rmsRunResult([A, B, {ok: false, region: 'C', time: [], signals: {}}], [{id: 'A', fNom: 60}, {id: 'B', fNom: 50}]);
  assert.deepEqual([...run.t], [0, 0.5, 1, 2, 3], 'a base é a união dos instantes'); assert.deepEqual(run.rmsRegions, ['A', 'B']);
  assert.deepEqual(Object.keys(run.signals).sort(), ['B.G1.Vt', 'G1.Vt', 'G1.d_delta', 'G1.speed', 'G2.d_delta', 'G2.speed']);   // o nome repetido é qualificado
  assert.deepEqual(run.times, {}, 'nenhum sinal contínuo vai para times');
  const sp = run.signals['G1.speed'];   // região A (0, .5, 1) interpolada em 0..3: linear dentro, NaN depois de 1
  assert.ok(sp[0] === 0 && Math.abs(sp[1] - 0.01) < 1e-15 && sp[2] === 0.01 && Number.isNaN(sp[3]) && Number.isNaN(sp[4]));
  const w50 = 2 * Math.PI * 50, d = run.signals['G2.d_delta'];
  assert.ok(Math.abs(d[2] - 0.5 * w50 * 0.02 * 1) < 1e-12 && Math.abs(d[4] - (d[2] + w50 * 0.02 * 2)) < 1e-12, 'ω₀ da região B (50 Hz), na base dela');
  const dA = run.signals['G1.d_delta'];   // trapézio na base da A (0, .5, 1) com ω₀ de 60 Hz, depois interpolada
  assert.ok(Math.abs(dA[2] - (0.5 * 2 * Math.PI * 60 * (0 + 0.01) * 0.5 + 0.5 * 2 * Math.PI * 60 * 0.02 * 0.5)) < 1e-9);
});

test('rmsRunResult: mesmos extremos e mesmo comprimento mas instantes internos diferentes não contam como a mesma base', () => {
  const A = {ok: true, region: 'A', time: [0, 0.2, 1], signals: {'G.Vt': [0, 2, 10]}};
  const B = {ok: true, region: 'B', time: [0, 0.8, 1], signals: {'H.Vt': [0, 8, 10]}};
  const run = rmsRunResult([A, B]);
  assert.deepEqual([...run.t], [0, 0.2, 0.8, 1]);                   // união
  assert.ok(Math.abs(run.signals['G.Vt'][2] - (2 + 8 * 0.6 / 0.8)) < 1e-12);     // A em 0.8, linear
  const h = run.signals['H.Vt'];                                    // B em t = 0.2 vale 2 (linear entre 0 e 0.8), não 8
  assert.ok(Math.abs(h[1] - 2) < 1e-12 && h[2] === 8 && h[3] === 10, [...h].join(','));
  // mesma base de verdade: sem interpolar
  const same = rmsRunResult([A, {ok: true, region: 'B', time: [0, 0.2, 1], signals: {'H.Vt': [5, 5, 5]}}]);
  assert.deepEqual([...same.signals['H.Vt']], [5, 5, 5]);
});

test('rmsRunResult: a região curta não perde o afundamento na malha da longa, e o Comparar usa só a janela finita', async () => {
  const {compareSignal, metricValue} = await import('../assets/js/ui/compare-core.js');
  const A = {ok: true, region: 'A', time: [0, 0.5, 1], signals: {'G.Vt': [1, 0.2, 1]}};
  const B = {ok: true, region: 'B', time: [0, 1, 2, 3], signals: {'H.Vt': [1, 1, 1, 1]}};
  const run = rmsRunResult([A, B]), i = [...run.t].indexOf(0.5);
  assert.ok(i >= 0 && Math.abs(run.signals['G.Vt'][i] - 0.2) < 1e-15, 'o mínimo de 0,2 pu em 0,5 s continua na base');
  const ref = {series: [{label: 'G.Vt', x: Float64Array.from([0, 0.5, 1, 2]), y: Float64Array.from([1, 0.2, 1, 1])}]};
  const cmp = compareSignal(ref, {series: [{label: 'G.Vt', x: run.t, y: run.signals['G.Vt']}]}, 'G.Vt');
  assert.ok(cmp && cmp.partial && cmp.t0 === 0 && cmp.t1 === 1, `janela finita comum [0, 1]: ${cmp?.t0}-${cmp?.t1}`);
  for (const m of ['maxError', 'rmsError', 'finalDiff']) assert.ok(Number.isFinite(metricValue(m, cmp)) && Math.abs(metricValue(m, cmp)) < 1e-12, m);
});

test('Comparar: o último ponto finito da referência conta, nas duas direções', async () => {
  const {compareSignal, metricValue, resample} = await import('../assets/js/ui/compare-core.js');
  const f = (x, y) => ({series: [{label: 'S', x: Float64Array.from(x), y: Float64Array.from(y)}]});
  assert.equal(resample([0, 1, 2], [0, 0, NaN], [1])[0], 0);
  const a = compareSignal(f([0, 1, 2], [0, 0, NaN]), f([0, 1], [0, 5]), 'S');
  assert.ok(a.t1 === 1 && metricValue('finalDiff', a) === 5 && metricValue('maxError', a) === 5, JSON.stringify([a.t1, [...a.err]]));
  const b = compareSignal(f([0, 1], [0, 5]), f([0, 1, 2], [0, 0, NaN]), 'S');
  assert.ok(b.t1 === 1 && metricValue('finalDiff', b) === -5);
});

test('rmsRunResult: acima do limite a região curta não some, o primeiro e o último instante ficam, e gridLimited avisa', () => {
  const A = {ok: true, region: 'A', time: Array.from({length: 101}, (_, i) => i / 100 * 2), signals: {'G.Vt': Array(101).fill(1)}};
  const B = {ok: true, region: 'B', time: [0.25, 0.5, 0.75], signals: {'H.Vt': [1, 0.1, 1]}};
  const run = rmsRunResult([A, B], [], 20), h = run.signals['H.Vt'];
  assert.ok(run.gridLimited && run.t.length <= 20 && run.t[0] === 0 && run.t[run.t.length - 1] === 2);
  assert.ok([...h].some((v) => Math.abs(v - 0.1) < 1e-12), 'o mínimo da região curta está na base');
  const tiny = rmsRunResult([{ok: true, region: 'A', time: [0, 1, 2], signals: {'G.Vt': [1, 1, 1]}}, B], [], 3);
  assert.ok(tiny.gridLimited && [...tiny.signals['H.Vt']].some(Number.isFinite), 'mesmo com limite mínimo a região curta tem amostras');
});

test('rmsRunResult: uma região só também respeita o limite, mantém primeiro, último e extremos, e o limite esgotado não ganha amostra extra', () => {
  const n = 5001, time = Array.from({length: n}, (_, i) => i * 1e-3), v = time.map((t) => Math.sin(t)), peak = 3777;
  v[peak] = 7; v[1234] = -7;   // picos que um passo fixo perderia
  const one = rmsRunResult([{ok: true, region: 'A', time, signals: {'G.Vt': v}}], [], 1000);
  assert.ok(one.gridLimited && one.t.length <= 1000, `uma região: ${one.t.length} pontos`);
  assert.equal(one.t[0], 0); assert.equal(one.t[one.t.length - 1], time[n - 1]);
  assert.ok(one.signals['G.Vt'].includes(7) && one.signals['G.Vt'].includes(-7), 'os extremos do sinal ficam na base');
  assert.equal(rmsRunResult([{ok: true, region: 'A', time, signals: {'G.Vt': v}}], [], n).gridLimited, false, 'no limite exato não há afinamento');
  // limite esgotado: só os primeiros e últimos instantes das regiões, nenhum a mais
  const A = {ok: true, region: 'A', time: Array.from({length: 40}, (_, i) => i), signals: {'G.Vt': Array(40).fill(1)}}, B = {ok: true, region: 'B', time: Array.from({length: 30}, (_, i) => i + 0.5), signals: {'H.Vt': Array(30).fill(1)}};
  const none = rmsRunResult([A, B], [], 4);
  assert.ok(none.gridLimited && none.t.length <= 4, `limite 4 deu ${none.t.length} pontos`);
  assert.deepEqual([...none.t], [0, 0.5, 29.5, 39]);
});
