import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { flattenModel, compileModel, validateModel } from '../assets/js/fastsim/model.js';
import { createRegistry, createDocument, fromJSON, descriptorPorts } from '../assets/js/editor/document.js';
import { fastsimDomain } from '../assets/js/editor/domains/fastsim.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fs-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));

/** Compact netlist: [id, type, {ports}, params] */
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const model = (components, simulation, extra = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 0.01, dt: 1e-5, decimation: 1, ...simulation }, ...extra });
const run = (m, p) => runModel(m, p, { loader });
const last = (a) => a[a.length - 1];

test('RC com fonte degrau por blocos', async () => {
  const R = 1e3, Cc = 1e-6, dt = 1e-5;
  const r = await run(model([
    C('S', 'step', { y: 'u' }, { t0: 0, before: 0, after: 5 }),
    C('V', 'vcontrolled', { p: 'n1', n: '0', u: 'u' }, { gain: 1 }),
    C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R }),
    C('C1', 'capacitor', { p: 'n2', n: '0' }, { C: Cc }),
    C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'vo' }),
    C('P', 'probe', { u: 'vo' }, { name: 'vc' })], { tStop: 5e-3, dt }));
  assert.equal(r.t.length, 501);
  for (const k of [10, 100, 500]) assert.ok(Math.abs(r.signals.vc[k] - 5 * (1 - Math.exp(-r.t[k] / (R * Cc)))) < 1e-6, `k=${k}`);
  assert.ok(r.signals.VM === r.signals['VM.v']);
});

test('tf contínua: resposta ao degrau de 1a ordem', async () => {
  const tau = 1e-3;
  const r = await run(model([
    C('S', 'step', { y: 'u' }, { before: 0, after: 1 }), C('F', 'tf', { u: 'u', y: 'y' }, { num: '[1]', den: `[${tau} 1]` }), C('P', 'probe', { u: 'y' }, { name: 'y' })], { tStop: 5e-3 }));
  for (const k of [1, 50, 300]) assert.ok(Math.abs(r.signals.y[k] - (1 - Math.exp(-r.t[k] / tau))) < 1e-9);
});

test('dtf = equação de diferenças em Ts', async () => {
  const dt = 1e-5, n = 4;
  const r = await run(model([
    C('S', 'sine', { y: 'u' }, { amp: 1, f: 500, phase: 0, offset: 0 }), C('F', 'dtf', { u: 'u', y: 'y' }, { num: '[1]', den: '[1 -0.5]', Ts: n * dt }), C('P', 'probe', { u: 'y' }, { name: 'y' }),
    C('Pu', 'probe', { u: 'u' }, { name: 'u' })], { tStop: 2e-3, dt }));
  let yv = 0, uPrev = 0, m = 0;
  for (let k = 0; k < r.t.length; k += n, m++) {   // y é discreto: só as amostras, em k·dt com k múltiplo de n
    yv = uPrev + 0.5 * yv; uPrev = r.signals.u[k];   // y[n] = u[n-1] + 0.5 y[n-1]
    assert.ok(Math.abs(r.signals.y[m] - yv) < 1e-12 && Math.abs(r.times.y[m] - r.t[k]) < 1e-15, `m=${m}`);
  }
  assert.equal(r.signals.y.length, m);
  assert.deepEqual(r.rates.y, { Ts: n * dt, offset: 0 });
});

test('pwm: razão cíclica -> média do conversor buck', async () => {
  const r = await run(model([
    C('Vin', 'vdc', { p: 'n1', n: '0' }, { V: 100 }),
    C('M', 'constant', { y: 'm' }, { value: 0.4 }), C('CR', 'carrier', { y: 'c' }, { f: 10000, min: 0, max: 1, phase: 0 }),
    C('PW', 'pwm', { m: 'm', c: 'c', g: 'g', gn: 'gn' }, { deadTime: 0 }),
    C('SW', 'switch', { p: 'n1', n: 'sw', g: 'g' }, { Ron: 1e-3, Roff: 1e7 }),
    C('D1', 'diode', { a: '0', k: 'sw' }, { Ron: 1e-3, Roff: 1e7, Vf: 0 }),
    C('L1', 'inductor', { p: 'sw', n: 'out' }, { L: 1e-3 }), C('C1', 'capacitor', { p: 'out', n: '0' }, { C: 1e-4 }),
    C('R1', 'resistor', { p: 'out', n: '0' }, { R: 10 }),
    C('VM', 'voltmeter', { p: 'out', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' })], { tStop: 0.03, dt: 1e-6, decimation: 10 }));
  const v = r.signals.vo, tail = v.slice(-300);
  const avg = tail.reduce((a, b) => a + b, 0) / tail.length;
  assert.ok(Math.abs(avg - 40) < 1.5, `avg=${avg}`);
  assert.ok(r.stats.topologies >= 2);
});

test('bloco de script: PI regula corrente de carga RL', async () => {
  const m = model([
    C('K', 'constant', { y: 'ref' }, { value: 5 }),
    C('SC', 'script', { u1: 'ref', u2: 'cur', y1: 'vu' }, { fn: 'pi_ctrl', nin: 2, nout: 1, Ts: 1e-4, state: 'Sint' }),
    C('V', 'vcontrolled', { p: 'n1', n: '0', u: 'vu' }, { gain: 1 }),
    C('AM', 'ammeter', { p: 'n1', n: 'n2', i: 'cur' }), C('R1', 'resistor', { p: 'n2', n: 'n3' }, { R: 1 }), C('L1', 'inductor', { p: 'n3', n: '0' }, { L: 1e-2 }),
    C('P', 'probe', { u: 'cur' }, { name: 'cur' })], { tStop: 0.3, dt: 1e-5, decimation: 10 },
  { states: { Sint: '0' }, scripts: { init: '', post: '', functions: 'function [u, S] = pi_ctrl(r, cur, t, S)\n e = r - cur;\n S = S + 0.05*e;\n u = 5*e + S;\nend\n' } });
  const r = await run(m);
  assert.ok(Math.abs(last(r.signals.cur) - 5) < 0.05, `i=${last(r.signals.cur)}`);
  assert.equal(r.stats.scriptCalls, 3001);
});

test('init com parâmetros, expressões e post com figuras', async () => {
  const m = model([
    C('V', 'vdc', { p: 'n1', n: '0' }, { V: 'Vs/2' }), C('R1', 'resistor', { p: 'n1', n: 'n2' }, { R: 'Rv*2' }), C('R2', 'resistor', { p: 'n2', n: '0' }, { R: 'Rv*2' }),
    C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'out.v' })], { tStop: 1e-4, dt: 1e-5 },
  { parameters: { Vs: { value: 20 } }, constants: { Rv: 100 }, scripts: { init: 'Rtot = 2;', functions: '', post: 'm = mean(out_v); figure(1); plot(t, out_v); disp(m);' } });
  const r = await run(m, { Vs: 40 });
  assert.ok(Math.abs(last(r.signals['out.v']) - 10) < 1e-6);
  assert.ok(Math.abs(r.vars.m - 10) < 1e-6);
  assert.ok(r.figures.length === 1 && r.figures[0].type === 'fig' && r.figures[0].ops.some((o) => o.op === 'set' && o.spec));
  assert.ok(r.output.join('').includes('10'));
});

test('laço algébrico é erro explícito', () => {
  const flat = flattenModel(model([C('G1', 'gain', { u: 'b', y: 'a' }, { K: 2 }), C('G2', 'gain', { u: 'a', y: 'b' }, { K: 2 })]));
  assert.throws(() => compileModel(flat), /laço algébrico/);
  const ok = flattenModel(model([C('G1', 'gain', { u: 'b', y: 'a' }, { K: 0.5 }), C('I', 'integrator', { u: 'a', y: 'b' }, {})]));
  assert.ok(compileModel(ok));
});

test('térmico: perda constante -> Tj = Tamb + P (Rth_jc + Rth_sa)', async () => {
  const r = await run(model([
    C('V1', 'vdc', { p: 'n1', n: '0' }, { V: 5 }), C('K', 'constant', { y: 'g' }, { value: 1 }),
    C('AM', 'ammeter', { p: 'n1', n: 'n2', i: 'cur' }), C('Q1', 'igbt', { c: 'n2', e: 'n3', g: 'g', j: 'th' }, { Rth_jc: 0.3 }),
    C('R1', 'resistor', { p: 'n3', n: '0' }, { R: 0.5 }), C('HS', 'heatsink', { p: 'th' }, { Rth: 0.5, Cth: 0.2, Tamb: 40 })],
  { tStop: 1, dt: 1e-4, thermalDecimation: 100, decimation: 100 }));
  const P = last(r.signals['Q1.Ploss']), i = last(r.signals.AM);
  assert.ok(Math.abs(P - i * (1 + 8e-3 * i)) < 1e-3 * P, `P=${P} i=${i}`);
  assert.ok(Math.abs(last(r.signals['Q1.Tj']) - (40 + P * 0.8)) < 1e-3 * P * 0.8 + 1e-3, `Tj=${last(r.signals['Q1.Tj'])}`);
});

test('motor de indução em vazio acelera até perto da velocidade síncrona', async () => {
  const f = 60, p = 2, ns = 2 * Math.PI * f / p;
  const r = await run(model([
    C('Vs', 'vsine3', { a: 'na', b: 'nb', c: 'nc', n: '0' }, { Vll: 380, f, phase: 0 }),
    C('M1', 'induction_motor', { a: 'na', b: 'nb', c: 'nc', shaft: 'sh' }, { p }),
    C('SP', 'speed_sensor', { p: 'sh', w: 'w' })], { tStop: 1, dt: 2e-4, mechDecimation: 5, decimation: 5 }));
  const w = r.signals['M1.w'];
  assert.ok(w[w.length >> 1] > 0 && last(w) > w[w.length >> 2]);
  assert.ok(Math.abs(last(w) - ns) / ns < 0.05, `w=${last(w)} ns=${ns}`);
  assert.ok(Math.abs(last(r.signals.SP) - last(w)) < 1e-9);
  console.log(`motor: ${(r.stats.steps / (r.stats.wallMs / 1000)).toFixed(0)} passos/s (${r.stats.steps} passos, ${r.stats.wallMs.toFixed(0)} ms)`);
});

const SUB = {
  format: 'eevl-fastsim-model', version: 1, name: 'rcf', parameters: { Rf: { value: 1000 } },
  netlist: { components: [
    C('R1', 'resistor', { p: 'a', n: 'b' }, { R: 'Rf' }), C('C1', 'capacitor', { p: 'b', n: '0' }, { C: 1e-6 }),
    C('P1', 'port', { p: 'a' }, { name: 'in', portKind: 'e' }), C('P2', 'port', { p: 'b' }, { name: 'out', portKind: 'e' })] },
};
test('submodelo hierárquico: achatamento e sobrescrita de parâmetro', async () => {
  const m = model([C('V', 'vdc', { p: 'n1', n: '0' }, { V: 5 }), C('X1', 'rcf', { in: 'n1', out: 'n2' }, { Rf: '2000' }), C('VM', 'voltmeter', { p: 'n2', n: '0', v: 'vo' }), C('P', 'probe', { u: 'vo' }, { name: 'vo' })],
    { tStop: 4e-3, dt: 1e-5 }, { submodels: { rcf: SUB } });
  const flat = flattenModel(m);
  assert.deepEqual(flat.components.map((c) => c.id).sort(), ['P', 'V', 'VM', 'X1/C1', 'X1/R1']);
  assert.ok(validateModel(m).ok);
  const r = await run(m);
  const k = 200;
  assert.ok(Math.abs(r.signals.vo[k] - 5 * (1 - Math.exp(-r.t[k] / 2e-3))) < 1e-6);
});

test('diagrama do editor (fios) -> mesmo resultado', async () => {
  const reg = createRegistry([fastsimDomain]);
  const doc = createDocument({ domain: 'fastsim', registry: reg });
  const mk = (id, type, x, y, params = {}) => {
    const d = reg.getType(type), pr = Object.fromEntries(Object.entries(d.params ?? {}).map(([k, s]) => [k, s.default]));
    return { id, type, domainId: 'fastsim', position: { x, y }, rotation: 0, mirror: false, params: { ...pr, ...params } };
  };
  const comps = [mk('V1', 'vdc', 0, 0, { V: '5' }), mk('R1', 'resistor', 200, 0, { R: '1000' }), mk('C1', 'capacitor', 400, 0, { C: '1e-6' }), mk('G1', 'ground', 600, 0),
    mk('VM1', 'voltmeter', 200, 300, { symbolStyle: 'differential', output: true }), mk('PR1', 'probe', 400, 300, { name: 'vo' })];
  const st = { version: 4, domain: 'fastsim', components: comps, junctions: [], wires: [], meta: {}, counters: { component: {}, wire: 0, junction: 0 } };
  const pos = (ref) => { const [c, p] = ref.split('.'), cc = comps.find((x) => x.id === c), pp = descriptorPorts(reg.getType(cc.type), cc.params).find((q) => q.id === p); return { x: cc.position.x + pp.offset.x, y: cc.position.y + pp.offset.y }; };
  const wire = (a, b) => { const A = pos(a), B = pos(b); const [ci, pi] = a.split('.'), [cj, pj] = b.split('.'); return { id: `W${st.wires.length + 1}`, from: { componentId: ci, portId: pi }, to: { componentId: cj, portId: pj }, vertices: A.x === B.x || A.y === B.y ? [] : [{ x: A.x, y: B.y }] }; };
  for (const [a, b] of [['V1.p', 'R1.p'], ['R1.n', 'C1.p'], ['C1.n', 'G1.p'], ['V1.n', 'G1.p'], ['VM1.p', 'R1.n'], ['VM1.n', 'G1.p'], ['VM1.v', 'PR1.u']]) st.wires.push(wire(a, b));
  const diagram = { format: 'eevl-editor-document', ...st };
  fromJSON(diagram, reg);
  const m = { format: 'eevl-fastsim-model', version: 1, name: 'd', diagram, simulation: { tStop: 4e-3, dt: 1e-5, decimation: 1 } };
  const r = await run(m);
  assert.ok(Math.abs(r.signals.vo[200] - 5 * (1 - Math.exp(-r.t[200] / 1e-3))) < 1e-6);
});
