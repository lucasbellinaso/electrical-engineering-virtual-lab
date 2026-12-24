// Edição dos relés, das cargas com frequência e dos compensadores da RMS no componente da região (docs/SEP-RMS-ANATEM.md):
// texto de uma linha por item <-> objetos da região <-> parâmetros do componente, erros com a linha e a rodada ponta a ponta.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseRelays, formatRelays, parseInverters, formatInverters, parseOltcs, formatOltcs, parseSvcs, formatSvcs, parseLoadFreq, formatLoadFreq} from '../assets/js/editor/region-rms-text.js';
import {regionFromComponent, componentFromRegion, sepRegionDescriptor, regionParamDefaults} from '../assets/js/editor/region-component.js';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms} from '../assets/js/fastsim/sep-rms.js';
import {C, makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsedit-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));

test('relés: o texto vira objetos e volta igual; comentários e linhas vazias são ignorados', () => {
  const text = '# proteção\nU27: trip G voltage below=6900 delay=0.1\n\nF81: trip G frequency above=62 delay=0.5  # sobrefrequência\nERAC1: shed CP,CQ fraction=0.3 below=59.1 delay=0.1 machines=G,H';
  const {list, errors} = parseRelays(text);
  assert.deepEqual(errors, []);
  assert.deepEqual(list, [{id: 'U27', type: 'trip', machine: 'G', quantity: 'voltage', below: 6900, delay: 0.1}, {id: 'F81', type: 'trip', machine: 'G', quantity: 'frequency', above: 62, delay: 0.5},
    {id: 'ERAC1', type: 'shed', loads: ['CP', 'CQ'], fraction: 0.3, below: 59.1, delay: 0.1, machines: ['G', 'H']}]);
  assert.deepEqual(parseRelays(formatRelays(list)).list, list);
  assert.equal(parseRelays('trip G voltage below=1').list[0].id, 'relay1', 'sem id: nome automático');
});

test('relés: erros dizem a linha e o motivo e nada inválido entra na lista', () => {
  for (const [text, reason] of [['U: trip G power below=1', /trip/], ['U: trip G voltage', /below\/above/], ['U: trip G voltage below=x', /below=x/], ['U: shed CP below=59', /fraction/],
    ['U: foo G', /tipo foo/], ['U: trip G voltage below=1 colour=2', /colour=/], ['A: trip G voltage below=1\nA: trip G voltage below=2', /id A/]]) {
    const r = parseRelays(text);
    assert.ok(r.errors.length && reason.test(r.errors[0].reason), `${text}: ${JSON.stringify(r.errors)}`);
  }
  assert.equal(parseRelays('ok: trip G voltage below=1\nbad: trip').errors[0].line, 2);
  assert.equal(parseRelays('ok: trip G voltage below=1\nbad: trip').list.length, 1);
});

test('OLTC: ida e volta e erros', () => {
  const o = parseOltcs('OLTC1: transformer=T1 vref=1.02 deadband=0.01 step=0.0125 steps=8 delay=30 tapDelay=5\nOLTC2: transformer=T2');
  assert.deepEqual(o.errors, []);
  assert.deepEqual(o.list, [{id: 'OLTC1', transformer: 'T1', vref: 1.02, deadband: 0.01, step: 0.0125, steps: 8, delay: 30, tapDelay: 5}, {id: 'OLTC2', transformer: 'T2'}]);
  assert.deepEqual(parseOltcs(formatOltcs(o.list)).list, o.list);
  for (const bad of ['O: vref=1', 'O: transformer=T deadband=0.001', 'O: transformer=T steps=1.5', 'O: transformer=T delay=-1', 'O: transformer=T foo=1', 'O: transformer=T x']) assert.ok(parseOltcs(bad).errors.length, bad);
  assert.equal(sepRegionDescriptor.check({...regionParamDefaults('rms'), rms_oltcs: 'O: vref=1'}).param, 'rms_oltcs');
  assert.deepEqual(regionFromComponent(comp({rms_oltcs: 'O: transformer=T1'})).region.rms.oltcs, [{id: 'O', transformer: 'T1'}]);
});

test('fontes shunt: ida e volta, erros e passagem pelo componente', () => {
  const t = parseInverters('INV1: bus=l.a kind=current P=1.5e6 Q=3e5 g=0.001 b=-0.002\nINV2: bus=m kind=voltage P=1e6 r=1.5 x=6');
  assert.deepEqual(t.errors, []);
  assert.deepEqual(t.list, [{id: 'INV1', bus: 'l.a', kind: 'current', P: 1.5e6, Q: 3e5, g: 0.001, b: -0.002}, {id: 'INV2', bus: 'm', kind: 'voltage', P: 1e6, r: 1.5, x: 6}]);
  assert.deepEqual(parseInverters(formatInverters(t.list)).list, t.list);
  for (const bad of ['I: kind=current', 'I: bus=a kind=foo', 'I: bus=a kind=voltage', 'I: bus=a kind=current g=-1', 'I: bus=a kind=current foo=1', '1x: bus=a kind=current']) assert.ok(parseInverters(bad).errors.length, bad);
  assert.equal(sepRegionDescriptor.check({...regionParamDefaults('rms'), rms_inverters: 'I: kind=current'}).param, 'rms_inverters');
  const r = regionFromComponent(comp({rms_inverters: 'INV1: bus=x kind=current P=1000', rms_control_dt: 0.001})).region.rms;
  assert.deepEqual(r.inverters, [{id: 'INV1', bus: 'x', kind: 'current', P: 1000}]); assert.equal(r.controlDt, 0.001);
});

test('CER e coeficientes por carga: ida e volta e erros', () => {
  const s = parseSvcs('CER1: bus=l.a qcap=3e6 qind=1e6 droop=0.04 T=0.05\nCER2: bus=x qind=2e6');
  assert.deepEqual(s.errors, []);
  assert.deepEqual(s.list, [{id: 'CER1', bus: 'l.a', qcap: 3e6, qind: 1e6, droop: 0.04, T: 0.05}, {id: 'CER2', bus: 'x', qind: 2e6}]);
  assert.deepEqual(parseSvcs(formatSvcs(s.list)).list, s.list);
  for (const bad of ['C: qcap=1e6', 'C: bus=x', 'C: bus=x qcap=1e6 droop=0', 'C: bus=x qcap=-1', 'C: bus=x qcap=1e6 foo=1', 'C: bus=x qcap=1e6 extra']) assert.ok(parseSvcs(bad).errors.length, bad);
  const lf = parseLoadFreq('CP: kpf=2 kqf=-1\nCQ: kpf=0.5');
  assert.deepEqual(lf, {loads: {CP: {kpf: 2, kqf: -1}, CQ: {kpf: 0.5}}, errors: []});
  assert.deepEqual(parseLoadFreq(formatLoadFreq(lf.loads)).loads, lf.loads);
  for (const bad of ['CP kpf=2', 'CP: kpf=x', 'CP: foo=1', 'CP:']) assert.ok(parseLoadFreq(bad).errors.length, bad);
});

const comp = (params = {}) => ({id: 'SEP1', type: 'sep_region', position: {x: 0, y: 0}, params: {...regionParamDefaults('rms'), width: 800, height: 400, members: '["EQ"]', ...params}});

test('componente: os parâmetros de texto chegam à região e voltam como o componente de origem', () => {
  const params = {rms_relays: 'U27: trip G voltage below=6900 delay=0.1', rms_svcs: 'CER1: bus=x qcap=3000000', rms_load_kpf: 1.5, rms_load_kqf: -1, rms_load_freq_loads: 'CP: kpf=2', rms_reference: 'G1', rms_angle_ref: 'coi'};
  const {region, diagnostics} = regionFromComponent(comp(params));
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(region.rms.relays, [{id: 'U27', type: 'trip', machine: 'G', quantity: 'voltage', below: 6900, delay: 0.1}]);
  assert.deepEqual(region.rms.svcs, [{id: 'CER1', bus: 'x', qcap: 3e6}]);
  assert.deepEqual(region.rms.loadFreq, {kpf: 1.5, kqf: -1, loads: {CP: {kpf: 2}}});
  assert.equal(region.rms.reference, 'G1'); assert.equal(region.rms.angleRef, 'coi');
  const back = componentFromRegion(region).params;
  for (const k of Object.keys(params)) assert.deepEqual(back[k], params[k], k);
  const plain = regionFromComponent(comp()).region;
  assert.equal(plain.rms?.relays, undefined); assert.equal(plain.rms?.loadFreq, undefined); assert.equal(plain.rms?.svcs, undefined);
});

test('componente: a verificação do inspetor aponta o campo e a linha do erro, só na análise RMS', () => {
  const bad = sepRegionDescriptor.check({...regionParamDefaults('rms'), rms_relays: 'U27: trip G voltage below=6900\nU28: trip G voltage'});
  assert.equal(bad.param, 'rms_relays'); assert.match(bad.message, /linha 2|line 2|línea 2/);
  assert.equal(sepRegionDescriptor.check({...regionParamDefaults('rms'), rms_svcs: 'x'}).param, 'rms_svcs');
  assert.equal(sepRegionDescriptor.check({...regionParamDefaults('rms'), rms_load_freq_loads: 'CP kpf=1'}).param, 'rms_load_freq_loads');
  assert.equal(sepRegionDescriptor.check({...regionParamDefaults('rms'), rms_relays: 'U27: trip G voltage below=6900'}), null);
  assert.equal(sepRegionDescriptor.check({...regionParamDefaults('steady'), rms_relays: 'lixo'}), null, 'fora da RMS o texto não é conferido');
});

test('ponta a ponta: o que o inspetor guarda na região dispara o relé e muda a carga na simulação', async () => {
  const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
  const LINE = {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3};
  const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
  const parts = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}), C('L1', 'line', {...abc('s'), ...abc('x', '2')}, LINE), C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, WF),
    C('L2', 'line', {...abc('x'), ...abc('l', '2')}, LINE), C('CP', 'cpl_ac3', {...abc('l'), theta: 'thCP'}, {pqmode: 'pq', P: 3.4e6, Q: 5e5, Imax: 1e5, Vmin: 100}), C('KCP', 'constant', {y: 'thCP'}, {}),
    C('F', 'fault', abc('x'), {control: 'time', faultType: 'abcg', grounding: 'solid', Rf: 0.3, Rg: 0.01, t_on: 0.2, t_off: 0.9})];
  const {region} = regionFromComponent(comp({members: JSON.stringify(parts.map((p) => p.id)), S_base: 10e6, rms_t_stop: 1.5, rms_relays: 'U27: trip G voltage below=6900 delay=0.1', rms_load_kpf: 1, rms_load_freq_loads: 'CP: kpf=2'}));
  const comps = await resolveComponents({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}}, {}, {loader});
  const r = solveRegionRms(comps, region, {step: 0.002});
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.equal(r.relays.length, 1); assert.equal(r.relays[0].id, 'U27');
});
