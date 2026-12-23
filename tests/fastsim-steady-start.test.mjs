// Partida da simulação em regime permanente (docs/SEP-EMT-START.md): periodicidade desde o primeiro ciclo, igualdade com o fluxo de potência do mesmo desenho, falta após a partida e motivos de recusa.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {INSERT_DEFAULTS} from '../assets/js/editor/view/region-interaction.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-steady-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k])), W = 2 * Math.PI * 60, T = 1 / 60;
const GRID = C('EQ', 'equivalent_grid', abc('g'), {Vn: 13800, Scc: 60e6, xr: 8, grounding: 'solid'});
const LINE = C('LN', 'line', {...abc('g'), ...abc('x', '2'), g: '0'}, {lineModel: 'pi', len: 20, R1: 0.1, L1: 1.2e-3, R0: 0.35, L0: 3.6e-3, C1: 1e-8, C0: 6e-9, sections: 2}), SERIES = C('LN', 'line', {...abc('g'), ...abc('x', '2')}, {...LINE.params, lineModel: 'series'}), LOAD = C('RL', 'resistor3ph', abc('x'), {R: 60});
const METER = [C('VM', 'voltmeter', {p: 'xa', n: '0', v: 'vm'}), C('PV', 'probe', {u: 'vm'}, {name: 'va'})];
const model = (parts, simulation = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', simulation, netlist: {components: parts}});
const run = async (parts, {cycles = 4, dt = 1e-5, ...sim} = {}) => { const log = [], r = await runModel(model(parts, {tStop: cycles * T, dt, decimation: 1, steadyStart: true, ...sim}), {}, {loader, onLog: (m) => log.push(m)}); return {...r, log, dt, cycles, steady: r.stats.steadyStart}; };
/** Maior diferença relativa entre o primeiro ciclo e o último. */
const drift = ({signals, dt, cycles}, name) => {
  const y = signals[name], at = (t) => { const i = Math.floor(t / dt + 1e-9), f = t / dt - i; return f > 1e-9 ? y[i] + f * (y[i + 1] - y[i]) : y[i]; };
  let top = 0, worst = 0; for (let k = 0; k < 200; k++) { const a = at(k * T / 200), b = at((k / 200 + cycles - 1) * T - 1e-9); top = Math.max(top, Math.abs(b)); worst = Math.max(worst, Math.abs(a - b)); }
  return worst / top;
};
const cpl = (p) => C('CP', 'cpl_ac3', {...abc('x'), ...(p.conn === 'Y' ? {n: '0'} : {})}, {P: 3e6, Q: 1e6, angle: 'int', Vn: 13800, Imax: 1000, ...p});
const torque = (id, shaft, value) => [C(`T${id}`, 'constant', {y: `t${id}`}, {value}), C(`Q${id}`, 'shaft_torque', {p: shaft, u: `t${id}`}, {gain: 1})];

test('redes, cargas e chaves: o primeiro ciclo já é o do regime', async () => {
  const TR = C('T', 'transformer3ph', {A: 'xa', B: 'xb', C: 'xc', ...abc('y'), n: '0'}, {conn1: 'D', conn2: 'Y', n1: 13800, n2: 127, r1: 0.05, r2: 1e-5, ll1: 1e-3, ll2: 1e-6, lm: 5}), uneven = PH.map((k, i) => C(`R${k}`, 'resistor', {p: `y${k}`, n: '0'}, {R: 0.1 * (1 + i)}));
  const SW = (contact0) => [C('S', 'switch', {p: 'xa', n: 'ya', p2: 'xb', n2: 'yb', p3: 'xc', n3: 'yc'}, {poles: 3, symbolStyle: 'timed', opening: 'zero', contact0, tFlip: -1}), C('RS', 'resistor3ph', abc('y'), {R: 60})];
  const dc = [C('V', 'vdc', {p: 'z', n: '0'}, {V: 10}), C('LZ', 'inductor', {p: 'z', n: 'zz'}, {L: 1}), C('RZ', 'resistor', {p: 'zz', n: '0'}, {R: 1}), C('AZ', 'voltmeter', {p: 'zz', n: '0', v: 'vz'}), C('PZ', 'probe', {u: 'vz'}, {name: 'vz'})];
  for (const [name, parts, tol] of [['linha', [LOAD], 1e-4], ['transformador', [TR, ...uneven], 1e-4], ['chave fechada', [LOAD, ...SW('closed')], 1e-4], ['chave aberta', [LOAD, ...SW('open')], 1e-4], ['constante', [LOAD, ...dc], 1e-4], ['potência em linha sem capacitância', [SERIES, cpl({})], 6e-3],
    ['potência em triângulo', [cpl({})], 6e-3], ['potência em estrela', [cpl({conn: 'Y'})], 6e-3], ['potência por fase', [cpl({perphase: true, Pa: 1e6, Pb: 3e5, Pc: 0, Qa: 0, Qb: 1e5, Qc: 2e5})], 6e-3]]) {
    const r = await run([GRID, ...(parts.includes(SERIES) ? [] : [LINE]), ...parts, ...METER]); assert.equal(r.steady.applied, true, `${name}: ${r.steady.reason}`); const d = drift(r, 'va'); assert.ok(d < tol, `${name}: ${d}`);
    if (name === 'constante') r.signals.vz.forEach((v) => near(v, 10, 1e-6));
  }
  // 69 kV para 13,8 kV em Δ–Y: resistências de 1 MΩ em paralelo com indutâncias de mH deixam a matriz mal escalada, mas o regime existe
  const step = await run([C('EQ', 'equivalent_grid', {...abc('g'), n: '0'}, {Vn: 69000, Scc: 1e9, xr: 10}), C('T', 'transformer3ph', {A: 'ga', B: 'gb', C: 'gc', ...abc('y'), n: '0'}, {conn1: 'D', conn2: 'Y', n1: 69000, n2: 7967.434, r1: 3.6, ll1: 0.11, r2: 0.05, ll2: 1.5e-3, lm: 200}),
    C('LN', 'line', {...abc('y'), ...abc('x', '2')}, {lineModel: 'series', len: 5, R1: 0.12, L1: 1e-3, R0: 0.35, L0: 3e-3}), cpl({P: 4e6, Q: 1.5e6}), C('K', 'capacitor3ph', abc('x'), {input: 'power', Qn: 1e6, Vn: 13800, fnom: 60}), ...METER]);
  assert.equal(step.steady.applied, true, step.steady.reason); assert.ok(drift(step, 'va') < 6e-3, `69 kV: ${drift(step, 'va')}`);
  assert.ok(drift(await run([GRID, LINE, LOAD, ...METER], {steadyStart: false}), 'va') > 1e-2, 'sem a opção há transitório de energização');
});

test('máquinas: torque do eixo, campo e velocidade em equilíbrio desde t = 0', async () => {
  const G = C('EQ', 'equivalent_grid', {...abc('x'), n: '0'}, {Vn: 380, Scc: 500e3, xr: 5, z0z1: 2}), IM = {Rs: 0.5, Rr: 0.4, Ls: 2e-3, Lr: 2e-3, Lm: 60e-3, p: 2, J: 1, B: 0.005}, PM = {Rs: 0.2, Ls: 4e-3, Ld: 4e-3, Lq: 7e-3, lambda: 0.75, p: 2, J: 1, B: 1e-3}, WF = {Rs: 0.2, Ls: 8e-3, Lq: 4.25e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 1, B: 0};
  const M = (type, p) => C('M', type, {...abc('x'), shaft: 'sh', ...(type === 'wfsm' ? {f: 'f', fn: '0'} : {})}, p), VF = C('VF', 'vdc', {p: 'f', n: '0'}, {V: 30}), UNEVEN = C('RU', 'resistor', {p: 'xa', n: 'xb'}, {R: 20});
  for (const [name, m, value, extra, tol] of [['indução', M('induction_motor', IM), -25, [], 1e-3], ['indução com Rc', M('induction_motor', {...IM, Rc: 200}), 20, [], 1e-3], ['indução desequilibrada', M('induction_motor', IM), -25, [UNEVEN], 5e-3],
    ['ímãs', M('pmsm', PM), 42, [], 1e-3], ['ímãs com Rc', M('pmsm', {...PM, Rc: 50}), -26, [], 1e-3], ['campo externo', M('wfsm', WF), 42, [VF], 1e-3]]) {
    const r = await run([G, m, ...torque('L', 'sh', value), ...extra], {cycles: 12, physicalCoupling: 'predictive'}); assert.equal(r.steady.applied, true, `${name}: ${r.steady.reason}`);
    for (const s of ['M.Te', 'M.w']) { const d = drift(r, s); assert.ok(d < tol, `${name} ${s}: ${d}`); }
  }
  // engrenagem: o torque da carga chega ao motor pela relação, e a velocidade da carga também parte do regime
  const geared = await run([G, M('pmsm', PM), C('GB', 'gearbox', {p: 'sh', n: 's2'}, {ratio: 4, B: 0}), C('JL', 'inertia', {p: 's2'}, {J: 5}), ...torque('L', 's2', -80)], {cycles: 12}); assert.equal(geared.steady.applied, true, geared.steady.reason); near(drift(geared, 'M.Te'), 0, 3e-3); near(geared.signals['M.Te'][0], 20 + PM.B * W / 2, 0.02);
});

test('mesmo desenho no fluxo de potência: tensões, escorregamento e ângulo iguais; tudo parado em regime', async () => {
  const im = {p: 2, ...INSERT_DEFAULTS.induction_motor}, sm = INSERT_DEFAULTS.wfsm, parts = [GRID, LINE, cpl({P: 1.5e6, Q: 5e5}), C('IM', 'induction_motor', {...abc('x'), shaft: 's1'}, im), C('SM', 'wfsm', {...abc('x'), shaft: 's2', f: 'f', fn: '0'}, sm)];
  const region = normalizeRegion({id: 'S', rect: {x: 0, y: 0, w: 800, h: 400}, members: parts.map((p) => p.id), Sbase: 1e7, representation: 'abc', mode: 'steady', analysis: 'power-flow'}).region, flow = solveRegionFlow(await resolveComponents(model(parts), {}, {loader}), region); assert.ok(flow.ok, JSON.stringify(flow.diagnostics));
  const {slip} = flow.elements.find((e) => e.id === 'IM').machine, {angle, field} = flow.elements.find((e) => e.id === 'SM').machine, w1 = (1 - slip) * W / im.p, w2 = W / sm.p, bus = flow.buses.find((b) => b.pins.includes('SM.a')).phases[0];
  const r = await run([...parts, ...torque('1', 's1', -im.flowPm / w1), ...torque('2', 's2', -sm.flowPm / w2), C('VF', 'vdc', {p: 'f', n: '0'}, {V: field * sm.Rf}), C('AN', 'speed_sensor', {p: 's2', w: 'w2'}), ...METER], {cycles: 10, physicalCoupling: 'predictive'}); assert.equal(r.steady.applied, true, r.steady.reason);
  near(r.signals['IM.w'][0] / w1, 1, 1e-6); near(r.signals['SM.w'][0] / w2, 1, 1e-9);
  const top = Math.SQRT2 * bus.V, rad = bus.angle * Math.PI / 180; r.signals.va.slice(0, 1667).forEach((v, k) => near(v / top, Math.sin(W * k * r.dt + rad), 4e-3, `k = ${k}`));
  const theta = r.signals['SM.theta']?.[0]; if (theta !== undefined) near(Math.cos(theta - (rad - angle * Math.PI / 180 - Math.PI)), 1, 1e-6);
  for (const s of ['va', 'IM.w', 'SM.w', 'IM.Te', 'SM.Te']) { const d = drift(r, s); assert.ok(d < 3e-3, `${s}: ${d}`); }
});

test('falta após a partida: igual à mesma falta depois de um longo assentamento', async () => {
  const at = (t_on) => [GRID, LINE, LOAD, C('F', 'fault', abc('x'), {faultType: 'ag', Rf: 0.5, t_on, t_off: t_on + 3 * T, grounding: 'solid'}), ...METER];
  const a = await run(at(T), {cycles: 6}), b = await run(at(31 * T), {cycles: 36, steadyStart: false}); assert.equal(a.steady.applied, true, a.steady.reason); assert.equal(b.steady, undefined);
  const late = (t) => { const x = (t + 30 * T) / b.dt, i = Math.floor(x + 1e-9), f = x - i; return b.signals.va[i] + f * (b.signals.va[i + 1] - b.signals.va[i]); };
  // fora dos degraus da falta, em que a tensão salta dentro de um passo
  for (let k = 0; k < a.signals.va.length - 2; k += 7) { const t = k * a.dt; if (Math.abs(t - T) > 3e-4 && t < 4 * T) near(a.signals.va[k] / 11000, late(t) / 11000, 5e-3, `t = ${t}`); }
});

test('sem regime calculável: o motivo é dito e a simulação é a de sempre', async () => {
  const base = [GRID, LINE, LOAD, ...METER], ramp = [C('RA', 'ramp', {y: 'u'}, {slope: 1}), C('VC', 'vcontrolled', {p: 'z', n: '0', u: 'u'}, {gain: 1}), C('RZ', 'resistor', {p: 'z', n: '0'}, {R: 1})];
  for (const [extra, reason] of [[[C('V', 'vsine', {p: 'z', n: '0'}, {Vpk: 1, f: 50}), C('RZ', 'resistor', {p: 'z', n: '0'}, {R: 1})], /frequências diferentes/], [ramp, /comandada por RA\.y/],
    [[C('D', 'diode', {a: 'xa', k: 'd'}), C('RD', 'resistor', {p: 'd', n: '0'}, {R: 100})], /D: o diodo conduz/], [[C('LS', 'sat_inductor', {p: 'xa', n: '0'})], /LS: .*sai do trecho inicial/],
    [[C('TH', 'constant', {y: 'th'}, {value: 0}), C('CP', 'cpl_ac3', {...abc('x'), theta: 'th'}, {P: 1e3, Q: 0, Imax: 10})], /CP usa ângulo externo/], [[cpl({P: 9e7, Imax: 1e5})], /não convergiu/]]) {
    const on = await run([...base, ...extra], {cycles: 1}), off = await run([...base, ...extra], {cycles: 1, steadyStart: false}); assert.equal(on.steady.applied, false); assert.match(on.steady.reason, reason);
    assert.ok(on.log.some((m) => m.startsWith('aviso: partida em regime não aplicada: '))); assert.deepEqual(on.signals.va, off.signals.va);
  }
  assert.match((await run([...base, C('VZ', 'vdc', {p: 'z', n: '0'}, {V: 10}), C('LV', 'inductor', {p: 'z', n: '0'}, {L: 1})], {cycles: 1})).steady.reason, /a parcela contínua da rede não tem regime permanente único/);
  assert.match((await run([C('R', 'resistor', {p: 'xa', n: '0'}, {R: 1}), ...METER], {cycles: 1})).steady.reason, /não há fonte senoidal/);
  const blocked = await run([...base, C('D', 'diode', {a: 'xa', k: 'd'}), C('VD', 'vdc', {p: 'd', n: '0'}, {V: 20000})]); assert.equal(blocked.steady.applied, true, 'diodo sempre bloqueado não impede o regime');
});

test('comando de chave: a medida senoidal entra com os extremos exatos, e o que pode mudar no ciclo é recusado', async () => {
  // chave que liga 10 V CC a um RC, comandada pela tensão de uma fonte de 60 Hz direta ou por blocos
  const go = async ({Vpk, phase = 0, blocks = [], gate = 'vm'}, on) => run([C('VS', 'vsine', {p: 'x', n: '0'}, {Vpk, f: 60, phase}), C('RX', 'resistor', {p: 'x', n: '0'}, {R: 1}), C('VM', 'voltmeter', {p: 'x', n: '0', v: 'vm'}), ...blocks,
    C('VD', 'vdc', {p: 'd', n: '0'}, {V: 10}), C('RD', 'resistor', {p: 'd', n: 'e'}, {R: 10}), C('S', 'switch', {p: 'e', n: 'o', g: gate}, {Ron: 0.01, Roff: 1e9}), C('RO', 'resistor', {p: 'o', n: '0'}, {R: 100}), C('CO', 'capacitor', {p: 'o', n: '0'}, {C: 1e-4}),
    C('VO', 'voltmeter', {p: 'o', n: '0', v: 'vo'}), C('PO', 'probe', {u: 'vo'}, {name: 'vo'})], {cycles: 2, dt: 1 / 60000, steadyStart: on});
  const level = (value) => C('K', 'constant', {y: 'k'}, {value}), over = (value, op = '>') => [level(value), C('A', 'mathfn', {u: 'vm', y: 'a'}, {fn: 'abs'}), C('G', 'compare', {a: 'a', b: 'k', y: 'g'}, {op})], rest = {gate: 'g'};
  const both = (value) => [...over(value), C('Z', 'constant', {y: 'z'}, {value: 0}), C('AND', 'logic', {u1: 'g', u2: 'z', y: 'h'}, {op: 'and', n: 2})];
  // uma faixa (sem fasor) na comparação: módulo menos nível, e comparação de uma comparação indefinida
  const shifted = [...over(0.5).slice(0, 2), C('SU', 'sum', {u1: 'a', u2: 'k', y: 's'}, {signs: '+-'}), C('Z', 'constant', {y: 'z'}, {value: 0}), C('G', 'compare', {a: 's', b: 'z', y: 'g'}, {op: '>'})], chained = [...over(0.5), C('H', 'compare', {a: 'g', b: 'k', y: 'h'}, {op: '>'})];
  // 5,625° põe o pico de 0,501 V entre duas de 32 amostras por ciclo
  for (const [name, o] of [['pico numa amostra', {Vpk: 0.501}], ['pico entre amostras', {Vpk: 0.501, phase: 5.625}], ['módulo acima do nível', {Vpk: 0.501, phase: 5.625, blocks: over(0.5), ...rest}], ['faixa comparada com zero', {Vpk: 1, blocks: shifted, ...rest}], ['comparação encadeada', {Vpk: 1, blocks: chained, gate: 'h'}], ['bloco sem regra', {Vpk: 0.4, blocks: [C('Q', 'mathfn', {u: 'vm', y: 'g'}, {fn: 'square'})], ...rest}]]) {
    const a = await go(o, true), b = await go(o, false); assert.equal(a.steady.applied, false, name); assert.match(a.steady.reason, /o comando de S varia no tempo/); assert.ok(a.log.some((m) => m.startsWith('aviso: partida em regime não aplicada: '))); assert.deepEqual(a.signals.vo, b.signals.vo, name);
  }
  for (const [name, o, vo] of [['pico abaixo', {Vpk: 0.499, phase: 5.625}, 0], ['módulo abaixo do nível', {Vpk: 0.499, phase: 5.625, blocks: over(0.5), ...rest}, 0], ['módulo abaixo, comparação invertida', {Vpk: 0.499, blocks: over(0.5, '<'), ...rest}, 1000 / 110.01], ['faixa sempre negativa', {Vpk: 0.4, blocks: shifted, ...rest}, 0], ['indefinido e zero', {Vpk: 5, blocks: both(0.5), gate: 'h'}, 0]]) {
    const a = await go(o, true); assert.equal(a.steady.applied, true, `${name}: ${a.steady.reason}`); a.signals.vo.forEach((v) => near(v, vo, 1e-5, name));
  }
});

test('síncrona: ondulação no campo ou corrente contínua no estator são recusadas', async () => {
  const WF = {Rs: 0.2, Ls: 8e-3, Lq: 4.25e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 1, B: 0}, go = (Vpk, extra = [], o = {}) => run([C('EQ', 'equivalent_grid', {...abc('x'), n: '0'}, {Vn: 380, Scc: 500e3, xr: 5, z0z1: 2}), C('M', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f', fn: '0'}, WF), ...torque('L', 'sh', 42), C('VF', 'vsine', {p: 'f', n: '0'}, {Vpk, f: 60, offset: 30}), ...extra], {cycles: 12, physicalCoupling: 'predictive', ...o});
  const dc = await go(0); assert.equal(dc.steady.applied, true, dc.steady.reason); assert.ok(drift(dc, 'M.Te') < 1e-3);
  const ac = await go(30), off = await go(30, [], {steadyStart: false}); assert.match(ac.steady.reason ?? '', /M: a corrente de campo tem parcela alternada/); for (const s of ['M.Te', 'M.w']) assert.deepEqual(ac.signals[s], off.signals[s]);
  assert.match((await go(0, [C('VB', 'vdc', {p: 'b', n: '0'}, {V: 20}), C('RB', 'resistor', {p: 'b', n: 'xa'}, {R: 5})], {cycles: 1})).steady.reason ?? '', /M: há corrente contínua no estator/);
});
