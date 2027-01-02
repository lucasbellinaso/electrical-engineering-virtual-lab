// Referencial de ângulo da RMS (docs/SEP-RMS-INVERTER.md, decisão 1; docs/SEP-RMS-ANATEM.md, seção 6): fasores, ângulos e comandos ficam no referencial da ilha, com o zero na
// fonte de referência do fluxo de partida. Girar essa fonte (o `phase` do equivalente de rede) gira a rede inteira e não muda nada físico: todas as saídas da região têm de ser as
// mesmas, e os comandos de fasor (ire, iim) calculados à mão com phase = 0 têm de valer sem mudança com qualquer phase.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsref-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const LINE = {lineModel: 'series', R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const NET = (phase) => [C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 13800, Scc: 300e6, xr: 8, phase}), C('L1', 'line', {...abc('g'), ...abc('m', '2')}, {...LINE, len: 8}),
  C('G', 'pmsm', {...abc('x'), shaft: 'sh'}, {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, lambda: 23, p: 2, B: 20, J: 800, flowPm: -1.8e6}), C('L2', 'line', {...abc('x'), ...abc('m', '2')}, {...LINE, len: 5})];
const BUS = 'L1.a2';
// fonte de corrente comandada no referencial da rede (ire, iim), fonte de tensão no eixo da tensão (ed, eq) na mesma barra, medidor nessa barra e outro na barra da máquina
const DRAWN = [C('INV1', 'sep_shunt_current', {...abc('m'), ire: 'cre', iim: 'cim'}, {P0: 1.2e6, Q0: 3e5}), C('VB', 'sep_shunt_voltage', {...abc('m'), ed: 'ced', eq: 'ceq'}, {P0: 0.4e6, Q0: -1e5, r: 0.5, x: 5, frame: 'voltage'}),
  C('FM1', 'sep_phasor_meter', {...abc('m'), vre: 'mre', vim: 'mim'}, {}), C('FM2', 'sep_phasor_meter', {...abc('x')}, {})];
const FAULT = [{time: 0.2, type: 'shunt', id: BUS, value: {re: 5, im: 0}}, {time: 0.32, type: 'shunt', id: BUS, value: {re: 0, im: 0}}];
const K = (id, y, value) => C(id, 'constant', {y}, {value});
/** Ire = I0 + Kp·(Vre0 − Vre) (ganho da tensão medida direto para a corrente: acoplamento implícito), Iim, Ed e Eq constantes. */
const blocks = (v, Kp = 0) => [K('KI0', 'i0', v.ire), K('KV0', 'v0', v.vre0 ?? 0), C('SE', 'sum', {u1: 'v0', u2: 'mre', y: 'ev'}, {signs: '+-'}), C('GK', 'gain', {u: 'ev', y: 'gv'}, {K: Kp}),
  C('SI', 'sum', {u1: 'i0', u2: 'gv', y: 'cre'}, {signs: '++'}), K('KIM', 'cim', v.iim), K('KED', 'ced', v.ed), K('KEQ', 'ceq', v.eq)];
const run = async (phase, v, Kp, rms = {}) => {
  const list = [...NET(phase), ...DRAWN, ...blocks(v, Kp)];
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: list.map((p) => p.id), Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics', rms: {tStop: 0.8, step: 0.005, ...rms}}).region;
  return solveRegionRms(await resolveComponents(model(list), {}, {loader}), region, {events: FAULT});
};
const initCmd = (r) => r.diagnostics.find((q) => q.code === 'rms-control-init-command');
/** Comandos de partida que o fluxo exige, lidos da verificação de partida (um por vez), e a tensão de partida medida; tudo com phase dado. */
const calibrate = async (phase) => {
  const v = {ire: 0, iim: 0, ed: 0, eq: 0};
  let r;
  for (let i = 0; i < 8; i++) {
    r = await run(phase, v, 0);
    const d = initCmd(r);
    if (!d) break;
    v[d.component.split('.')[1]] = d.expected;
  }
  assert.ok(r.ok, JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error')));
  return {...v, vre0: r.signals['FM1.vre'][0]};
};
/** Maior diferença entre duas simulações, sinal a sinal (relativa à escala do sinal, piso 1), na partida (`i0`) e na trajetória toda. */
const worst = (a, b) => {
  assert.deepEqual(Object.keys(a.signals).sort(), Object.keys(b.signals).sort());
  assert.deepEqual(a.time, b.time);
  let w = 0, at = '', w0 = 0, at0 = '';
  for (const [k, xs] of Object.entries(a.signals)) {
    const scale = Math.max(1, ...xs.map(Math.abs));
    xs.forEach((x, i) => { const d = Math.abs(x - b.signals[k][i]) / scale; if (d > w) { w = d; at = `${k}[${i}]`; } if (i === 0 && d > w0) { w0 = d; at0 = k; } });
  }
  return {w, at, w0, at0};
};
// Tolerâncias: a partida (fluxo e regime, i = 0) é a mesma até 1e-12. Na trajetória, girar o referencial muda o arredondamento das componentes (re, im), e com ele o Jacobiano por
// diferenças finitas do acoplamento implícito (passo 1e-7·max(1,|x|) em cada componente) e o ponto em que as iterações param (resíduo do comando ≤ 1e-12 pu; Newton da rede
// ≤ 1e-10): a diferença medida fica em ~1e-11 da escala do sinal (phase = 30 e −135; a antes da correção era a própria rotação, 0,52 rad). O limite da trajetória é 1e-10.
const TOL0 = 1e-12, TOL = 1e-10;
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
let base = null;
const reference = async () => (base ??= await (async () => { const v = await calibrate(0); return {v, r: await run(0, v, 2)}; })());

test('phase da fonte de referência: todas as saídas (barras, rotor, fontes e medidores) são as mesmas, e o comando calculado com phase = 0 vale sem mudança', async () => {
  const {v, r: r0} = await reference();
  assert.ok(r0.ok, JSON.stringify(r0.diagnostics.filter((d) => d.severity === 'error')));
  assert.ok(!r0.diagnostics.some((d) => d.code === 'rms-control-sampled' || d.code === 'rms-control-algebraic'), 'laço proporcional resolvido com a rede (implícito)');
  assert.ok(Math.min(...r0.signals['INV1.vmag']) < 0.95 * r0.signals['INV1.vmag'][0], 'a falta mexe na rede');
  for (const phase of [30, -135, 200]) {
    const r = await run(phase, v, 2);   // mesmos ire/iim/ed/eq e mesma Vre0, calculados com phase = 0
    assert.ok(r.ok && !initCmd(r), `phase = ${phase}: ${JSON.stringify(r.diagnostics.filter((d) => d.severity === 'error'))}`);
    const {w, at, w0, at0} = worst(r, r0);
    assert.ok(w0 < TOL0, `phase = ${phase}: maior diferença na partida ${w0} em ${at0}`);
    assert.ok(w < TOL, `phase = ${phase}: maior diferença ${w} em ${at}`);
    // e a verificação de partida pede, com esse phase, os mesmos comandos
    const again = await calibrate(phase);
    for (const k of ['ire', 'iim', 'ed', 'eq', 'vre0']) assert.ok(Math.abs(again[k] - v[k]) < 1e-12 * (1 + Math.abs(v[k])), `phase = ${phase}: comando ${k} ${again[k]} ≠ ${v[k]}`);
  }
});

test('comandos no referencial da ilha: o comando girado pelo phase da fonte (referencial absoluto) é recusado, e o esperado é o do referencial da ilha', async () => {
  const {v} = await reference(), phi = 30 * Math.PI / 180;
  const abs = {...v, ire: v.ire * Math.cos(phi) - v.iim * Math.sin(phi), iim: v.ire * Math.sin(phi) + v.iim * Math.cos(phi)};
  const r = await run(30, abs, 0), d = initCmd(r);
  assert.ok(!r.ok && d, JSON.stringify(r.diagnostics));
  const k = d.component.split('.')[1];
  assert.equal(d.component.split('.')[0], 'INV1');
  assert.ok(Math.abs(d.expected - v[k]) < 1e-12 * (1 + Math.abs(v[k])), `${k}: esperado ${d.expected}, referencial da ilha ${v[k]}`);
});

test('dentro de uma simulação os ângulos estão num só referencial: medidor = ângulo da barra, fem da referência em zero, rotor na mesma referência das barras', async () => {
  const r = await run(30, (await reference()).v, 2), deg = Math.PI / 180;
  assert.ok(r.ok);
  r.time.forEach((t, i) => {
    assert.ok(Math.abs(wrap(r.signals['FM1.vang'][i] - r.signals[`${BUS}.angle`][i] * deg)) < 1e-12, `FM1.vang = ${BUS}.angle em t = ${t}`);
    assert.ok(Math.abs(wrap(r.signals['FM2.vang'][i] - r.signals['G.a.angle'][i] * deg)) < 1e-12, `FM2.vang = G.a.angle em t = ${t}`);
    assert.ok(Math.abs(r.signals['EQ.e.angle'][i]) < 1e-9, `a fem do equivalente (a referência) fica em zero: ${r.signals['EQ.e.angle'][i]}`);
    assert.ok(Math.abs(r.signals['INV1.vre'][i] - r.signals['INV1.vmag'][i] * Math.cos(r.signals['INV1.vang'][i])) < 1e-12);
  });
  // o rotor é medido na mesma referência: com a máquina como referência dos ângulos, a barra dela fica no ângulo (barra − rotor) da simulação sem referência
  const g = await run(30, (await reference()).v, 2, {angleRef: 'G'});
  assert.ok(g.ok);
  r.time.forEach((t, i) => {
    assert.ok(Math.abs(g.signals['G.delta'][i]) < 1e-15);
    assert.ok(Math.abs(wrap((r.signals['G.a.angle'][i] - g.signals['G.a.angle'][i]) * deg - r.signals['G.delta'][i])) < 1e-12, `G.a.angle com angleRef = G em t = ${t}`);
  });
});

test('angleRef (máquina e centro de inércia) também não depende do phase da fonte de referência', async () => {
  const {v} = await reference();
  for (const angleRef of ['G', 'coi']) {
    const a = await run(0, v, 2, {angleRef}), b = await run(30, v, 2, {angleRef});
    assert.ok(a.ok && b.ok);
    const {w, at, w0, at0} = worst(b, a);
    assert.ok(w0 < TOL0, `angleRef = ${angleRef}: maior diferença na partida ${w0} em ${at0}`);
    assert.ok(w < TOL, `angleRef = ${angleRef}: maior diferença ${w} em ${at}`);
  }
});
