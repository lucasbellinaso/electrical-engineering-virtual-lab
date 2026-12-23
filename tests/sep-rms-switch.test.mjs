// Chaves com comando próprio na dinâmica RMS (docs/SEP-RMS-CANVAS.md): abertura e fechamento por tempo (tFlip, tBack) como eventos de ramo, nos dois métodos.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmssw-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
const line = (id, from, to) => C(id, 'line', {...abc(from), ...abc(to, '2')}, LINE);
// grade em s; duas linhas em paralelo até x (gerador): L1 direta e L2 por m, com a chave SW em série entre m e x
const base = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}), line('L1', 's', 'x'), line('L2', 's', 'm'), C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, WF)];
const sw = (p = {}) => C('SW', 'switch', {p: 'ma', p2: 'mb', p3: 'mc', n: 'xa', n2: 'xb', n3: 'xc'}, {poles: 3, symbolStyle: 'timed', contact0: 'closed', tFlip: 0.3, tBack: -1, Ron: 1e-3, ...p});
const FAULT = C('F', 'fault', {...abc('x')}, {control: 'time', faultType: 'abcg', grounding: 'solid', Rf: 2, Rg: 0.01, t_on: 0.2, t_off: 0.26});
const run = async (parts, members, o = {}) => {
  const comps = await resolveComponents(model(parts), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, {tStop: 1, step: 0.002, ...o});
};
const MEM = (...extra) => ['EQ', 'L1', 'L2', 'G', ...extra];
const at = (r, t, side) => r.time.findIndex((x, k) => Math.abs(x - t) < 1e-12 && r.sides[k] === side);

test('chave fechada que abre em tFlip: nada muda antes; no instante a potência elétrica salta e o ângulo é contínuo (Tustin e ode45)', async () => {
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const closed = await run([...base, sw({tFlip: -1})], MEM('SW'), m), opens = await run([...base, sw()], MEM('SW'), m);
    assert.ok(closed.ok && opens.ok, JSON.stringify([closed.diagnostics, opens.diagnostics]));
    const b = at(opens, 0.3, 'before'), a = at(opens, 0.3, 'after');
    assert.ok(b > 0 && a > b, 'dois lados em 0,3 s');
    for (let k = 0; k <= b; k++) near(opens.signals['G.Pe'][k], closed.signals['G.Pe'][k], 1e-6 * 3e6, 'igual antes da abertura');
    near(opens.signals['G.delta'][a], opens.signals['G.delta'][b], 1e-12, 'δ contínuo');
    assert.ok(Math.abs(opens.signals['G.Pe'][a] - opens.signals['G.Pe'][b]) > 1e3, 'Pe salta com a perda de uma linha: ' + (opens.signals['G.Pe'][a] - opens.signals['G.Pe'][b]));
    assert.equal(opens.time.filter((x) => Math.abs(x - 0.3) < 1e-12).length, 2);
  }
});

test('falta seguida da abertura da linha: o rotor oscila mais que sem a abertura e os métodos concordam', async () => {
  const o = {tStop: 2, step: 0.002}, ref = {tStop: 2, method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11};
  const tu = await run([...base, FAULT, sw({tFlip: 0.26})], MEM('F', 'SW'), o), od = await run([...base, FAULT, sw({tFlip: 0.26})], MEM('F', 'SW'), ref), keep = await run([...base, FAULT, sw({tFlip: -1})], MEM('F', 'SW'), o);
  assert.ok(tu.ok && od.ok && keep.ok, JSON.stringify([tu.diagnostics, od.diagnostics, keep.diagnostics]));
  const swing = (r) => Math.max(...r.signals['G.delta']) - Math.min(...r.signals['G.delta']);
  assert.ok(swing(tu) > swing(keep) * 1.02, `abrir a linha aumenta a oscilação: ${swing(tu)} contra ${swing(keep)}`);
  near(tu.signals['G.delta'].at(-1), od.signals['G.delta'].at(-1), 2e-2, 'δ Tustin × ode45');
});

test('chave aberta no início fecha em tFlip, abre de novo em tBack, e a partida é a da rede sem a linha', async () => {
  const without = await run([...base.filter((c) => c.id !== 'L2')], MEM().filter((i) => i !== 'L2'), {tStop: 0.5}), r = await run([...base, sw({contact0: 'open', tFlip: 0.1, tBack: 0.3})], MEM('SW'), {tStop: 0.5});
  assert.ok(without.ok && r.ok, JSON.stringify([without.diagnostics, r.diagnostics]));
  near(r.signals['G.Pe'][0], without.signals['G.Pe'][0], 1e-6 * 3e6, 'partida sem a linha em paralelo');
  const b = at(r, 0.1, 'before'), a = at(r, 0.1, 'after');
  near(r.signals['G.Pe'][b], without.signals['G.Pe'][0], 2e3, 'antes de fechar: como sem a linha'); assert.ok(Math.abs(r.signals['G.Pe'][a] - r.signals['G.Pe'][b]) > 1e3, 'fecha: Pe salta');
  const b2 = at(r, 0.3, 'before'), a2 = at(r, 0.3, 'after');
  assert.ok(b2 > 0 && a2 > b2 && Math.abs(r.signals['G.Pe'][a2] - r.signals['G.Pe'][b2]) > 1e3, 'abre de novo em tBack');
});

test('chave de comando constante não gera evento; tFlip infinito é recusado', async () => {
  const constant = await run([...base, C('SW', 'switch', {p: 'ma', p2: 'mb', p3: 'mc', n: 'xa', n2: 'xb', n3: 'xc', g: 'cmd'}, {poles: 3, Ron: 1e-3}), C('K', 'constant', {y: 'cmd'}, {value: 1})], MEM('SW'), {tStop: 0.2});
  assert.ok(constant.ok, JSON.stringify(constant.diagnostics)); assert.equal(constant.time.length, constant.sides.length);
  assert.ok(!constant.sides.includes('after'), 'sem eventos');
  const bad = await run([...base, sw({tFlip: Infinity})], MEM('SW'), {tStop: 0.2});
  assert.ok(!bad.ok && bad.diagnostics.some((d) => d.code === 'rms-switch-time' && d.component === 'SW'), JSON.stringify(bad.diagnostics));
});

test('abertura que ilhas o gerador (rejeição total de carga): Pe cai a zero e o rotor acelera', async () => {
  const radial = [base[0], line('L2', 's', 'm'), base[3], sw({tFlip: 0.2})];
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const r = await run(radial, ['EQ', 'L2', 'G', 'SW'], {tStop: 1, ...m});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const a = at(r, 0.2, 'after');
    assert.ok(Math.abs(r.signals['G.Pe'][a]) < 1e-3 * 3e6, 'ilhado e sem carga: Pe ~ 0: ' + r.signals['G.Pe'][a]);
    assert.ok(r.signals['G.speed'].at(-1) > r.signals['G.speed'][a] + 1e-5, 'o rotor acelera sem carga');
  }
});
