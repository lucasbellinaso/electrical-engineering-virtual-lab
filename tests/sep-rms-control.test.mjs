// Controladores desenhados fora da região na dinâmica RMS (docs/SEP-RMS-CONTROL.md): AVR e regulador de velocidade de blocos de sinal contra os
// controladores internos do motor (mesmas equações), recusas com motivo e inicialização do regime.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {resolveComponents} from '../assets/js/fastsim/runner.js';
import {solveRegionRms, claimOrphanControls} from '../assets/js/fastsim/sep-rms.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-rmsctl-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PH = ['a', 'b', 'c'], abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const model = (parts) => ({format: 'eevl-fastsim-model', version: 1, name: 't', netlist: {components: parts}});
const WF = {Rs: 0.01, Ls: 8e-3, Ld: 8e-3, Lq: 8e-3, Maf: 0.05, Rf: 2, Lf: 1, p: 2, J: 3000, B: 0, flowPm: -3e6, flowExc: 'voltage', flowV: 13800};
const REGION = [C('EQ', 'equivalent_grid', {...abc('s'), n: '0'}, {Vn: 13800, Scc: 500e6, xr: 10}),
  C('L', 'line', {...abc('s'), ...abc('x', '2')}, {lineModel: 'series', len: 10, R1: 0.1, L1: 1.2e-3, R0: 0.3, L0: 3e-3}),
  C('G', 'wfsm', {...abc('x'), shaft: 'sh', f: 'f1', fn: '0'}, WF),
  C('F', 'fault', {...abc('x')}, {control: 'time', faultType: 'abc', grounding: 'solid', Rf: 2, Rg: 0.01, t_on: 0.2, t_off: 0.3})];
const MEMBERS = ['EQ', 'L', 'G', 'F'];
const run = async (parts, o = {}) => {
  const comps = await resolveComponents(model(parts), {}, {loader});
  const region = normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members: MEMBERS, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region;
  return solveRegionRms(comps, region, o);
};
const W = 2 * Math.PI * 60, Vph = 13800 / Math.sqrt(3);
// AVR desenhado: Efd = Efd0 + Ka (Vref − Vt), tudo em volts de campo. Vf0 = Rf·If0 vem do regime do gerador.
const avr = (vf0, vref, extra = {}) => [C('VM', 'voltmeter', {p: 'xa', n: '0', v: 'vt'}), C('VR', 'constant', {y: 'vref'}, {value: vref}),
  C('E', 'sum', {u1: 'vref', u2: 'vt', y: 'err'}, {signs: '+-'}), C('KA', 'gain', {u: 'err', y: 'ka'}, {K: extra.Ka ?? 0.05}),
  C('F0', 'constant', {y: 'vf0'}, {value: vf0}), C('S', 'sum', {u1: 'vf0', u2: 'ka', y: 'vf'}, {signs: '++'}),
  C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];

test('AVR desenhado: a partida pede o regime e o diagnóstico traz o valor esperado', async () => {
  const wrong = await run([...REGION, ...avr(1, Vph)]);
  assert.equal(wrong.ok, false);
  const d = wrong.diagnostics.find((x) => x.code === 'rms-control-init-command');
  assert.ok(d, JSON.stringify(wrong.diagnostics)); assert.equal(d.unit, 'V'); assert.ok(d.expected > 0 && d.value === 1 + 0.05 * (Vph - Vph) || Math.abs(d.value - 1) < 1e-6, JSON.stringify(d));
});
test('AVR desenhado: a tensão de campo sobe na falta e Tustin concorda com ode45', async () => {
  const probe = await run([...REGION, ...avr(1, Vph)]);
  const vf0 = probe.diagnostics.find((x) => x.code === 'rms-control-init-command').expected;
  const drawn = await run([...REGION, ...avr(vf0, Vph)], {tStop: 1.5, step: 0.002});
  assert.ok(drawn.ok, JSON.stringify(drawn.diagnostics));
  // sem AVR a fem fica constante
  const plain = await run(REGION, {tStop: 1.5, step: 0.002});
  const peakE = (r) => Math.max(...r.signals['G.Efd']), e0 = drawn.signals['G.Efd'][0];
  assert.ok(peakE(drawn) > e0 + 1e-4, 'a tensão de campo sobe na falta');
  assert.ok(Math.abs(plain.signals['G.Efd'].at(-1) - plain.signals['G.Efd'][0]) < 1e-9, 'sem AVR a fem fica constante');
  // a corrente de campo nominal reproduz o fluxo: Efd inicial igual à fem do fluxo
  near(drawn.signals['G.Efd'][0], plain.signals['G.Efd'][0], 1e-9);
  // ode45 concorda com o Tustin com o controlador desenhado
  const ref = await run([...REGION, ...avr(vf0, Vph)], {tStop: 1.5, method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
  near(drawn.signals['G.delta'].at(-1), ref.signals['G.delta'].at(-1), 5e-3, 'δ'); near(drawn.signals['G.Efd'].at(-1), ref.signals['G.Efd'].at(-1), 5e-3, 'Efd');
});
test('integrador no AVR: o regime fixa a saída do integrador e a referência precisa zerar a entrada', async () => {
  const pi = (vref) => [C('VM', 'voltmeter', {p: 'xa', n: '0', v: 'vt'}), C('VR', 'constant', {y: 'vref'}, {value: vref}), C('E', 'sum', {u1: 'vref', u2: 'vt', y: 'err'}, {signs: '+-'}),
    C('KP', 'gain', {u: 'err', y: 'kp'}, {K: 0.05}), C('I', 'integrator', {u: 'err', y: 'ki'}, {ki: 0.2}), C('S', 'sum', {u1: 'kp', u2: 'ki', y: 'vf'}, {signs: '++'}),
    C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
  const good = await run([...REGION, ...pi(Vph)], {tStop: 1, step: 0.005});
  assert.ok(good.ok, JSON.stringify(good.diagnostics));
  near(good.signals['G.Efd'].at(0), good.signals['G.Efd'].at(1), 1e-9);   // sem transitório de partida
  const bad = await run([...REGION, ...pi(Vph * 1.02)]);
  assert.ok(bad.diagnostics.some((d) => d.code === 'rms-control-reference'), JSON.stringify(bad.diagnostics));
});
test('recusas com o motivo: bloco sem modelo, elétrico fora da região, sensor fora da região', async () => {
  const codes = async (extra) => { const r = await run([...REGION, ...extra]); if (process.env.DBG) console.log(JSON.stringify(r.diagnostics)); return r.diagnostics.map((d) => d.code); };
  assert.ok((await codes([C('K', 'constant', {y: 'k'}, {value: 1}), C('DZ', 'pwm', {m: 'k', c: 'k', g: 'z', gn: 'z2'}, {})])).includes('rms-control-unsupported'));
  assert.ok((await codes([C('R1', 'resistor', {p: 'xa', n: '0'}, {R: 10})])).includes('flow-boundary'), 'elétrico ligado à região, fora dela');
  assert.ok((await codes([C('R1', 'resistor', {p: 'q', n: '0'}, {R: 10})])).includes('rms-control-unsupported'), 'elétrico solto fora da região');
  assert.ok((await codes([C('VM', 'voltmeter', {p: 'zz', n: '0', v: 'v'}, {}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'v'}, {gain: 1})])).includes('rms-control-sensor'));
});

test('regulador de velocidade desenhado (queda e atraso da turbina em tf, torque no eixo): resposta e concordância Tustin × ode45', async () => {
  const w0 = 2 * Math.PI * 60 / 2;
  const gov = (T0, extra = []) => [C('SP', 'speed_sensor', {p: 'sh', w: 'w'}, {}), C('W0', 'constant', {y: 'wref'}, {value: w0}), C('E', 'sum', {u1: 'wref', u2: 'w', y: 'dw'}, {signs: '+-'}),
    C('KG', 'gain', {u: 'dw', y: 'kg'}, {K: 4000}), C('TB', 'tf', {u: 'kg', y: 'tb'}, {num: '[1]', den: '[0.5 1]'}), C('T0', 'constant', {y: 't0'}, {value: T0}),
    C('S', 'sum', {u1: 't0', u2: 'tb', y: 'tq'}, {signs: '++'}), C('TQ', 'shaft_torque', {p: 'sh', u: 'tq'}, {gain: 1}), ...extra];
  const probe = await run([...REGION, ...gov(1)]);
  const d = probe.diagnostics.find((x) => x.code === 'rms-control-init-command');
  assert.ok(d && d.unit === 'N·m', JSON.stringify(probe.diagnostics));
  const opts = {tStop: 1.5, step: 0.002};
  const r = await run([...REGION, ...gov(d.expected)], opts);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  near(r.signals['G.Pm'][0], -WF.flowPm, 2e3, 'Pm inicial = potência do fluxo');
  assert.ok(Math.max(...r.signals['G.Pm'].map((v) => Math.abs(v - r.signals['G.Pm'][0]))) > 1e3, 'o regulador move a potência mecânica');
  const ref = await run([...REGION, ...gov(d.expected)], {tStop: 1.5, method: 'ode45', maxStep: 0.002, relTol: 1e-9, absTol: 1e-11});
  near(r.signals['G.delta'].at(-1), ref.signals['G.delta'].at(-1), 5e-3, 'δ'); near(r.signals['G.Pm'].at(-1) / 1e6, ref.signals['G.Pm'].at(-1) / 1e6, 5e-3, 'Pm');
});

// ---- revisão da #738: várias regiões, degraus como descontinuidade, atuadores únicos, sinais escalares ----
const rn = (parts, suf) => parts.map((p) => ({...p, id: p.id + suf, ports: Object.fromEntries(Object.entries(p.ports).map(([k, v]) => [k, typeof v === 'string' && v !== '0' ? v + suf : v]))}));
const runMany = async (groups, optsOf) => {
  const parts = groups.flatMap((g) => g.parts), comps = await resolveComponents(model(parts), {}, {loader});
  const regions = groups.map((g, i) => normalizeRegion({id: 'SEP' + (i + 1), rect: {x: 0, y: 0, w: 800, h: 400}, members: g.members, Sbase: 10e6, representation: 'positive', mode: 'rms', analysis: 'rms-dynamics'}).region);
  return claimOrphanControls(regions.map((r, i) => solveRegionRms(comps, r, {...optsOf[i], multi: regions.length > 1, otherMembers: regions.filter((o) => o !== r).flatMap((o) => o.members)})));
};
const vf0Of = async () => (await run([...REGION, ...avr(1, Vph)])).diagnostics.find((x) => x.code === 'rms-control-init-command').expected;
const stepDrive = (vf0, t0, after = 2) => [C('ST', 'step', {y: 'vf'}, {t0, before: vf0, after: vf0 * after}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];

test('duas regiões RMS no mesmo modelo: cada uma lê só os seus controles e as duas rodam, com durações diferentes', async () => {
  const vf0 = await vf0Of(), A = [...REGION, ...avr(vf0, Vph)];
  const alone = await run(A, {tStop: 0.1, step: 0.005});
  assert.ok(alone.ok, JSON.stringify(alone.diagnostics)); assert.equal(alone.time.length, 21);
  const B = rn(A, '2'), ids = (parts) => parts.filter((p) => ['EQ', 'L', 'G', 'F'].some((m) => p.id.startsWith(m)) && !['F0', 'VM'].includes(p.id)).map((p) => p.id);
  const mA = ids(A).filter((i) => MEMBERS.includes(i)), mB = mA.map((i) => i + '2');
  const [ra, rb] = await runMany([{parts: A, members: mA}, {parts: B, members: mB}], [{tStop: 0.1, step: 0.005}, {tStop: 0.2, step: 0.005}]);
  assert.ok(ra.ok && rb.ok, JSON.stringify([ra.diagnostics, rb.diagnostics]));
  assert.equal(ra.time.length, 21); assert.equal(rb.time.length, 42);   // 41 pontos da grade + o segundo lado da falta em 0,2 s
  near(ra.signals['G.Efd'].at(-1), alone.signals['G.Efd'].at(-1), 1e-9);
  assert.ok(rb.signals['G2.Efd'] && rb.signals['G2.delta']);
  // controle ligado ao lado errado continua sendo recusado, com motivo
  const wrong = rn([C('VM', 'voltmeter', {p: 'xa', n: '0', v: 'vt'}), C('VC', 'vcontrolled', {p: 'zz', n: '0', u: 'vt'}, {gain: 1})], '9');
  const [rw] = await runMany([{parts: [...REGION, ...wrong], members: MEMBERS}], [{tStop: 0.05}]);
  assert.ok(rw.diagnostics.some((d) => d.severity === 'error'), JSON.stringify(rw.diagnostics));
});

test('degrau de campo: Vt é contínua na troca (na grade, fora dela e em tStop), nos dois métodos, e Efd muda de lado a lado', async () => {
  const vf0 = await vf0Of(), t = (r, e, side) => r.time.findIndex((x, k) => Math.abs(x - e) < 1e-12 && r.sides[k] === side);
  for (const m of [{step: 0.005}, {method: 'ode45', maxStep: 0.005}]) for (const t0 of [0.05, 0.0523, 0.1]) {
    const r = await run([...REGION, ...stepDrive(vf0, t0)], {tStop: 0.1, ...m});
    assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const b = t(r, t0, 'before'), a = t(r, t0, 'after');
    assert.ok(b >= 0 && a >= 0, `dois lados em ${t0}`);
    near(r.signals['G.Vt'][a], r.signals['G.Vt'][b], 1e-6 * 13800, 'Vt contínua');
    near(r.signals['G.Vt'][b], r.signals['G.Vt'][0], 1e-3 * 13800, 'Vt ainda no valor inicial antes do degrau');
    near(r.signals['G.Efd'][b], r.signals['G.Efd'][0], 1e-6, 'comando antigo à esquerda');
  }
  // o degrau em 50 ms e o fim exato em 50 ms não deixam a tensão se mexer
  const end = await run([...REGION, ...stepDrive(vf0, 0.05)], {tStop: 0.05, step: 0.005}), late = await run([...REGION, ...stepDrive(vf0, 0.0523)], {tStop: 0.05, step: 0.005});
  near(end.signals['G.Vt'].at(-1), late.signals['G.Vt'].at(-1), 1e-6 * 13800, 'degrau em tStop não adianta o efeito');
});

test('um atuador de campo e um de torque por máquina: duplicados são recusados em qualquer ordem', async () => {
  const vf0 = await vf0Of(), one = [C('K1', 'constant', {y: 'k1'}, {value: vf0}), C('A1', 'vcontrolled', {p: 'f1', n: '0', u: 'k1'}, {gain: 1})];
  const two = [C('K2', 'constant', {y: 'k2'}, {value: vf0}), C('A2', 'vcontrolled', {p: 'f1', n: '0', u: 'k2'}, {gain: 1})];
  for (const parts of [[...one, ...two], [...two, ...one]]) {
    const r = await run([...REGION, ...parts], {tStop: 0.05});
    assert.ok(!r.ok && r.diagnostics.some((d) => d.code === 'rms-control-two-actuators'), JSON.stringify(r.diagnostics));
  }
  const tq = (n) => [C('KT' + n, 'constant', {y: 'kt' + n}, {value: 1}), C('T' + n, 'shaft_torque', {p: 'sh', u: 'kt' + n}, {gain: 1})];
  assert.ok((await run([...REGION, ...tq(1), ...tq(2)])).diagnostics.some((d) => d.code === 'rms-control-two-actuators'));
  // campo e torque na mesma máquina são válidos: o motivo de recusa, se houver, não é a duplicidade
  const mixed = await run([...REGION, ...one, ...tq(1)], {tStop: 0.05});
  assert.ok(!mixed.diagnostics.some((d) => d.code === 'rms-control-two-actuators'), JSON.stringify(mixed.diagnostics));
});

test('sinais vetoriais em constante e degrau são recusados, nunca truncados', async () => {
  const vf0 = await vf0Of(), vec = (b) => b.diagnostics.some((d) => d.code === 'rms-control-vector');
  assert.ok(vec(await run([...REGION, C('K', 'constant', {y: 'vf'}, {value: [vf0, 123]}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})])));
  for (const p of [{before: [vf0, 1], after: 2 * vf0}, {before: vf0, after: [2 * vf0, 5]}]) {
    assert.ok(vec(await run([...REGION, C('ST', 'step', {y: 'vf'}, {t0: 0.05, ...p}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})])), JSON.stringify(p));
  }
  assert.ok((await run([...REGION, C('K', 'constant', {y: 'vf'}, {value: [vf0]}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})], {tStop: 0.05})).ok);
});

test('com duas regiões, um controle que nenhuma reivindica (atuador invertido) é recusado em todas, e os dois controles válidos continuam rodando', async () => {
  const vf0 = await vf0Of(), A = [...REGION, ...avr(vf0, Vph)], B = rn(A, '2'), mA = MEMBERS, mB = MEMBERS.map((i) => i + '2');
  const inverted = [C('KI', 'constant', {y: 'ki'}, {value: vf0}), C('VI', 'vcontrolled', {p: '0', n: 'f1', u: 'ki'}, {gain: 1})];
  const single = await run([...REGION, ...inverted], {tStop: 0.1});
  assert.ok(single.diagnostics.some((d) => d.code === 'rms-control-actuator'), 'uma região já recusava');
  const bad = await runMany([{parts: [...A, ...inverted], members: mA}, {parts: B, members: mB}], [{tStop: 0.1}, {tStop: 0.1}]);
  for (const r of bad) assert.ok(!r.ok && r.diagnostics.some((d) => d.code === 'rms-control-unattached' && d.component === 'KI'), JSON.stringify(r.diagnostics));
  assert.ok(bad.every((r) => !('groups' in r)));
  const good = await runMany([{parts: A, members: mA}, {parts: B, members: mB}], [{tStop: 0.1}, {tStop: 0.1}]);
  assert.ok(good.every((r) => r.ok && !r.diagnostics.some((d) => d.severity === 'error')), JSON.stringify(good.map((r) => r.diagnostics)));
});

// ---- motor de blocos do FastSim no passo da RMS (acoplamento amostrado, sep-rms-blocks.js) ----
const avrDz = (vf0, vref, extra = []) => [C('VM', 'voltmeter', {p: 'xa', n: '0', v: 'vt'}), C('VR', 'constant', {y: 'vref'}, {value: vref}),
  C('E', 'sum', {u1: 'vref', u2: 'vt', y: 'err0'}, {signs: '+-'}), C('DZ', 'deadzone', {u: 'err0', y: 'err'}, {start: 0, end: 0}), C('KA', 'gain', {u: 'err', y: 'ka'}, {K: 0.05}),
  C('F0', 'constant', {y: 'vf0'}, {value: vf0}), C('S', 'sum', {u1: 'vf0', u2: 'ka', y: 'vf'}, {signs: '++'}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1}), ...extra];

test('bloco fora do conjunto compilado (zona morta nula): roda no motor de blocos, avisa o atraso de um passo e se aproxima do AVR compilado', async () => {
  const vf0 = await vf0Of(), o = {tStop: 1.5, step: 0.001};
  const ref = await run([...REGION, ...avr(vf0, Vph)], o), r = await run([...REGION, ...avrDz(vf0, Vph)], o);
  assert.ok(r.ok, JSON.stringify(r.diagnostics));
  assert.ok(r.diagnostics.some((d) => d.code === 'rms-control-sampled' && d.severity === 'warning'), 'avisa o atraso de um passo');
  assert.ok(Math.max(...r.signals['G.Efd']) > r.signals['G.Efd'][0] + 1e-4, 'a tensão de campo sobe na falta');
  near(r.signals['G.delta'].at(-1), ref.signals['G.delta'].at(-1), 2e-2, 'δ'); near(r.signals['G.Efd'].at(-1), ref.signals['G.Efd'].at(-1), 2e-2, 'Efd');
  assert.equal(r.time.length, ref.time.length, 'os ticks do motor não criam amostras extras');
});
test('motor de blocos: partida sem transitório, ode45 concorda com o Tustin e a zona morta realmente age', async () => {
  const vf0 = await vf0Of(), tu = await run([...REGION, ...avrDz(vf0, Vph)], {tStop: 1, step: 0.001}), od = await run([...REGION, ...avrDz(vf0, Vph)], {tStop: 1, method: 'ode45', step: 0.001, maxStep: 0.001});
  assert.ok(tu.ok && od.ok, JSON.stringify([tu.diagnostics, od.diagnostics]));
  near(tu.signals['G.Efd'][0], tu.signals['G.Efd'][1], 1e-6, 'sem transitório');
  near(tu.signals['G.delta'].at(-1), od.signals['G.delta'].at(-1), 5e-3, 'Tustin × ode45');
  const wide = await run([...REGION, ...avrDz(vf0, Vph).map((c) => (c.id === 'DZ' ? {...c, params: {...c.params, start: -1e9, end: 1e9}} : c))], {tStop: 1, step: 0.001});
  assert.ok(wide.ok, JSON.stringify(wide.diagnostics)); near(wide.signals['G.Efd'].at(-1), wide.signals['G.Efd'][0], 1e-9, 'zona morta enorme: o regulador não age');
});
test('motor de blocos: regime inconsistente é recusado com o valor entregue e o esperado; PWM continua recusado', async () => {
  const vf0 = await vf0Of(), bad = await run([...REGION, ...avrDz(vf0 * 1.1, Vph)], {tStop: 0.5, step: 0.001});
  const d = bad.diagnostics.find((x) => x.code === 'rms-control-init-command');
  assert.ok(!bad.ok && d && Math.abs(d.expected - vf0) < 1e-6 * vf0 && Math.abs(d.value - 1.1 * vf0) < 1e-6 * vf0, JSON.stringify(bad.diagnostics));
  const pwm = await run([...REGION, ...avrDz(vf0, Vph), C('PW', 'pwm', {m: 'vf', c: 'vf', g: 'g1', gn: 'g2'}, {})], {tStop: 0.2, step: 0.001});
  assert.ok(pwm.diagnostics.some((x) => x.code === 'rms-control-unsupported' && x.component === 'PW'), JSON.stringify(pwm.diagnostics));
});

test('revisão da #746: tick e evento simultâneos (0.009×30 contra 0.27), atuador vetorial pelo motor de blocos e arquivos recusados', async () => {
  const vf0 = await vf0Of(), flt = (off) => REGION.map((c) => (c.id === 'F' ? {...c, params: {...c.params, t_on: 0.2, t_off: off}} : c));
  for (const m of [{step: 0.009}, {method: 'ode45', step: 0.009, maxStep: 0.009}]) {
    const a = await run([...flt(0.27), ...avrDz(vf0, Vph)], {tStop: 0.4, ...m}), b = await run([...flt(30 * 0.009), ...avrDz(vf0, Vph)], {tStop: 0.4, ...m});
    assert.ok(a.ok && b.ok, JSON.stringify([a.diagnostics, b.diagnostics]));
    const at = (r, t) => r.time.findIndex((x) => x > t);
    near(a.signals['G.Efd'][at(a, 0.279)], b.signals['G.Efd'][at(b, 0.279)], 1e-6, 'mesma trajetória');
    const pair = (r, t) => r.time.filter((x) => Math.abs(x - t) < 1e-9).length;
    assert.equal(pair(a, 0.27), 2, 'só o par before/after em 0.27'); assert.equal(pair(b, 30 * 0.009), 2);
  }
  const f35 = await run([...flt(0.35), ...avrDz(vf0, Vph)], {tStop: 0.4, step: 0.001});
  assert.equal(f35.time.filter((x) => Math.abs(x - 0.35) < 1e-9).length, 2, 'sem terceira amostra em 0.35');
  const drive = (value) => [C('K', 'constant', {y: 'k'}, {value}), C('DZ', 'deadzone', {u: 'k', y: 'vf'}, {start: 0, end: 0}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
  for (const v of [[vf0, 123], [vf0, 1000]]) assert.ok((await run([...REGION, ...drive(v)], {tStop: 0.05})).diagnostics.some((d) => d.code === 'rms-control-vector' && d.component === 'VC'), JSON.stringify(v));
  assert.ok((await run([...REGION, ...drive(vf0)], {tStop: 0.05})).ok, 'escalar continua válido');
  const file = (type, ports) => run([...REGION, C('K', 'constant', {y: 'k'}, {value: vf0}), C('DZ', 'deadzone', {u: 'k', y: 'vf'}, {start: 0, end: 0}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1}), C('FX', type, ports, {})], {tStop: 0.05});
  assert.ok((await file('to_file', {u: 'vf'})).diagnostics.some((d) => d.code === 'rms-control-unsupported' && d.component === 'FX'), 'escrita');
  assert.ok((await file('from_file', {y: 'fy'})).diagnostics.some((d) => d.code === 'rms-control-unsupported' && d.component === 'FX'), 'leitura');
});

test('revisão da #746 (2): atrasos discretos — o regime não é provado antes da fila esvaziar; período incompatível devolve rms-control-engine', async () => {
  const vf0 = await vf0Of(), o = {tStop: 0.05, step: 0.001};
  const delay = (value, N, extra = {}) => [C('K', 'constant', {y: 'k'}, {value}), C('DL', 'delayn', {u: 'k', y: 'vf'}, {N, x0: vf0, Ts: 0.001, ...extra}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
  for (const N of [5, 20, 40]) {
    const bad = await run([...REGION, ...delay(2 * vf0, N)], o);
    assert.ok(!bad.ok && bad.diagnostics.some((d) => d.code === 'rms-control-init-command'), `N=${N} ${JSON.stringify(bad.diagnostics)}`);
    const good = await run([...REGION, ...delay(vf0, N)], o);
    assert.ok(good.ok, `N=${N} ${JSON.stringify(good.diagnostics)}`);
    for (const v of good.signals['G.Efd']) near(v, good.signals['G.Efd'][0], 1e-9, `N=${N} trajetória constante`);
  }
  // períodos múltiplos do passo: a fila de 20 amostras a 5 ms leva 100 ms para renovar o conteúdo
  for (const Ts of [0.002, 0.005]) {
    const bad = await run([...REGION, ...delay(2 * vf0, 20, {Ts})], {tStop: 0.15, step: 0.001});
    assert.ok(!bad.ok && bad.diagnostics.some((d) => d.code === 'rms-control-init-command'), `Ts=${Ts} ${JSON.stringify(bad.diagnostics)}`);
    const good = await run([...REGION, ...delay(vf0, 20, {Ts})], {tStop: 0.15, step: 0.001});
    assert.ok(good.ok, `Ts=${Ts} ${JSON.stringify(good.diagnostics)}`);
    for (const v of good.signals['G.Efd']) near(v, good.signals['G.Efd'][0], 1e-9, `Ts=${Ts} trajetória constante`);
  }
  const noTs = await run([...REGION, ...delay(vf0, 20, {Ts: undefined})], o);
  assert.ok(!noTs.ok && noTs.diagnostics.some((d) => d.code === 'rms-control-engine' && typeof d.component === 'string' && d.reason), JSON.stringify(noTs.diagnostics));
  const badTs = await run([...REGION, ...delay(vf0, 20, {Ts: 0.0003})], o);
  assert.ok(!badTs.ok && badTs.diagnostics.some((d) => d.code === 'rms-control-engine'), JSON.stringify(badTs.diagnostics));
});

test('revisão da #746 (3): método do bloco não congela o integrador (rampa analítica); estado interno que evolui atrás de zona morta não prova regime', async () => {
  const vf0 = await vf0Of(), o = {tStop: 0.2, step: 0.001};
  const chain = (src, integ, dz = {start: -1, end: 1}) => [C('K0', 'constant', {y: 'u0'}, {value: src}), C('I', 'integrator', {u: 'u0', y: 'xi'}, integ), C('DZ', 'deadzone', {u: 'xi', y: 'dz'}, dz),
    C('F0', 'constant', {y: 'vf0'}, {value: vf0}), C('S', 'sum', {u1: 'vf0', u2: 'dz', y: 'vf'}, {signs: '++'}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
  // o método do integrador é ajuste da simulação (simulation.integration), nunca do bloco: método por estágios no bloco não congela o integrador no motor da RMS
  const ramp = (method) => [C('ST', 'step', {y: 'u0'}, {t0: 0.05, before: 0, after: 0.5 * vf0}), C('I', 'integrator', {u: 'u0', y: 'xi'}, {x0: 0, method}),
    C('F0', 'constant', {y: 'vf0'}, {value: vf0}), C('S', 'sum', {u1: 'vf0', u2: 'xi', y: 'vf'}, {signs: '++'}), C('VC', 'vcontrolled', {p: 'f1', n: '0', u: 'vf'}, {gain: 1})];
  for (const method of ['rk4', 'heun', 'tustin']) {
    const r = await run([...REGION, ...ramp(method)], {tStop: 0.15, step: 0.001});
    assert.ok(r.ok, method + JSON.stringify(r.diagnostics));
    const E = r.signals['G.Efd'], k = r.time.findIndex((x) => x >= 0.15 - 1e-12);
    near(E[k] / E[0], 1 + 0.5 * (0.15 - 0.05), 3e-3, `${method}: rampa analítica Vf0 (1 + 0,5 (t − t0))`);   // comando = Vf0 + ∫ 0,5 Vf0 dt
  }
  // entrada constante 1 e integrador euler em zero atrás da zona morta [-1, 1]: a saída fica em zero por ~1 s, mas o estado cresce
  const hidden = await run([...REGION, ...chain(1, {x0: 0, method: 'euler'})], o);
  assert.ok(!hidden.ok && hidden.diagnostics.some((d) => d.code === 'rms-control-engine' && /estados internos/.test(d.reason)), JSON.stringify(hidden.diagnostics));
  // entrada nula: o integrador está parado de verdade e a partida é aceita
  const still = await run([...REGION, ...chain(0, {x0: 0, method: 'euler'})], o);
  assert.ok(still.ok, JSON.stringify(still.diagnostics));
  for (const v of still.signals['G.Efd']) near(v, still.signals['G.Efd'][0], 1e-9, 'trajetória constante');
});
