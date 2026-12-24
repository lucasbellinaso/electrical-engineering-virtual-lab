// Blocos script (scripts.functions) no controle desenhado da RMS: rodam no motor de blocos, no passo da RMS, e dão a mesma resposta que o bloco de ganho equivalente.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents, scriptHostOf} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsscr-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const REGION = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}),
  C('L', 'line', {...abc('s'), ...abc('x', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}),
  C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f1', fn: '0'}, WF),
  C('F', 'fault', {...abc('x')}, {control: 'time', faultType: 'abc', grounding: 'solid', Rf: 2, Rg: 0.01, t_on: 0.2, t_off: 0.3})];
const MEMBERS = ['EQ', 'L', 'G', 'F'], Vph = 13800 / Math.sqrt(3);
const run = async (parts, functions = '', withHost = true, o = {}, states = undefined) => {
  const model = {format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}, ...(states ? {states} : {}), scripts: {init: '', post: '', functions}};
  const comps = await resolveComponents(model, {}, {loader}), scriptHost = withHost ? await scriptHostOf(model, {}, {loader}) : null;
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: MEMBERS, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, {tStop: 1, step: 0.002, scriptHost, ...o});
};
// AVR: Efd = Vf0 + K(Vref − Vt); o ganho K é um bloco `gain` ou uma função do script
const avr = (vf0, k) => [C('VM', 'voltmeter', {p: 'xa', n: '0', v: 'vt'}), C('VR', 'constant', {y: 'vref'}, {value: Vph}), C('E', 'sum', {u1: 'vref', u2: 'vt', y: 'err'}, {signs: '+-'}),
  k === 'script' ? C('KA', 'script', {u1: 'err', y1: 'ka'}, {fn: 'kavr', nin: 1, nout: 1, Ts: 0, state: ''}) : C('KA', 'gain', {u: 'err', y: 'ka'}, {K: 0.05}),
  C('F0', 'constant', {y: 'vf0'}, {value: vf0}), C('S', 'sum', {u1: 'vf0', u2: 'ka', y: 'vf'}, {signs: '++'}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
const FN = 'function y = kavr(e)\n  y = 0.05*e;\nend\n';

test('script no AVR desenhado: mesma resposta que o bloco de ganho, nos dois métodos', async () => {
  const vf0 = (await run([...REGION, ...avr(1, 'gain')], '', false)).diagnostics.find((d) => d.code === 'rms-control-init-command').expected;
  for (const m of [{}, {method: 'ode45', maxStep: 0.002}]) {
    const ref = await run([...REGION, ...avr(vf0, 'gain')], '', false, m), sc = await run([...REGION, ...avr(vf0, 'script')], FN, true, m);
    assert.ok(ref.ok && sc.ok, JSON.stringify([ref.diagnostics, sc.diagnostics]));
    if (m.method) { near(sc.signals['G.Efd'].at(-1), ref.signals['G.Efd'].at(-1), 2e-3 * ref.signals['G.Efd'].at(-1), 'Efd final (ode45)'); near(Math.max(...sc.signals['G.Efd']), Math.max(...ref.signals['G.Efd']), 5e-3 * ref.signals['G.Efd'][0], 'pico de Efd'); }
    else {   // o script passa pelo motor de blocos: acoplamento amostrado, um passo de atraso
      assert.equal(sc.time.length, ref.time.length);
      for (let k = 0; k < ref.time.length; k++) near(sc.signals['G.Efd'][k], ref.signals['G.Efd'][k], 2e-3 * Math.abs(ref.signals['G.Efd'][k]), `Efd ${ref.time[k]}`);
    }
    assert.ok(Math.max(...sc.signals['G.Efd']) - Math.min(...sc.signals['G.Efd']) > 1e-4, 'o AVR atua na falta');
  }
});

test('script com estado (filtro de 1ª ordem no ganho do AVR) roda; sem host de funções o bloco é recusado com o motivo', async () => {
  const lag = 'function [u, S] = lagk(e, t, S)\n  S = S + 0.2*(0.05*e - S);\n  u = S;\nend\n';
  const mk = (vf0) => [...REGION, ...avr(vf0, 'gain').filter((c) => c.id !== 'KA'), C('KA', 'script', {u1: 'err', y1: 'ka'}, {fn: 'lagk', nin: 1, nout: 1, Ts: 0, state: 'S'})];
  const model = (vf0) => run(mk(vf0), lag, true, {}, {S: '0'});
  const d = (await model(1)).diagnostics.find((x) => x.code === 'rms-control-init-command');
  assert.ok(d, 'a partida confere o comando com o regime');
  const r = await model(d.expected);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.ok(Math.max(...r.signals['G.Efd']) - Math.min(...r.signals['G.Efd']) > 1e-4, 'o AVR com filtro atua na falta');
  const none = await run([...REGION, ...avr(1, 'script')], FN, false);
  assert.ok(!none.ok && none.diagnostics.some((d) => /^rms-control/.test(d.code)), JSON.stringify(none.diagnostics));
});
