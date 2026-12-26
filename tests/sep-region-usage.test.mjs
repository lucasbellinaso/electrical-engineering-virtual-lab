// Uso da Região SEP a partir da paleta (docs/SEP-REGION-CANVAS.md, "Valores com que os componentes nascem"): o que cada botão insere, o caso típico com os valores de inserção resolvido no fluxo e no EMT,
// o retorno à terra interno da rede equivalente e da falta, e a carga trifásica que mede o próprio ângulo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDocument, createRegistry} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {createRegionTools} from '../assets/js/editor/view/region-interaction.js';
import {defaultVariant, normalizeRegion} from '../assets/js/editor/regions.js';
import {drawnPinMessage} from '../assets/js/editor/port-profile.js';
import {flowLabelPlan} from '../assets/js/editor/region-flow-model.js';
import {resolveComponents, runModel} from '../assets/js/fastsim/runner.js';
import {AmpWindow, dampingConductance, expandCplAc} from '../assets/js/fastsim/cpl-ac.js';
import {solveRegionFlow} from '../assets/js/fastsim/sep-flow.js';
import {C, makeLoader, nearAbs as near} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'eevl-usage-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const reg = createRegistry([fastsimDomain]), PH = ['a', 'b', 'c'], W = 2 * Math.PI * 60, S3 = Math.sqrt(3);
const abc = (net, s = '') => Object.fromEntries(PH.map((k) => [k + s, net + k]));
const wrap = (d) => ((d + 540) % 360 + 360) % 360 - 180;
const model = (body, extra = {}) => ({format: 'eevl-fastsim-model', version: 1, name: 't', ...body, ...extra});
const region = (members, o = {}) => normalizeRegion({id: 'SEP1', rect: {x: 0, y: 0, w: 800, h: 400}, members, Sbase: 10e6, representation: 'abc', mode: 'steady', analysis: 'power-flow', ...o}).region;
const flow = async (parts, o) => solveRegionFlow(await resolveComponents(model({netlist: {components: parts}}), {}, {loader}), region(parts.map((p) => p.id), o));
/** Fasor RMS (referência seno) do último ciclo. */
const phasor = (x, dt) => { const N = Math.round(1 / 60 / dt); let re = 0, im = 0; for (let j = x.length - N; j < x.length; j++) { re += x[j] * Math.sin(W * j * dt); im += x[j] * Math.cos(W * j * dt); } return {V: Math.SQRT2 * Math.hypot(re, im) / N, angle: Math.atan2(im, re) * 180 / Math.PI}; };

function scene(params = {}) {
  const doc = createDocument({registry: reg, domain: 'fastsim'}), stack = createCommandStack(doc);
  stack.addComponent({type: 'sep_region', id: 'SEP1', position: {x: 0, y: 0}, params: {width: 1400, height: 500, ...params}});
  const tools = createRegionTools(doc, stack), at = (type, x, y) => stack.transaction('inserir', (s) => { const id = s.addComponent({type, position: {x, y}, params: tools.insertParams(type, {x, y})}); tools.assertInserted(type, tools.assignOnInsert(s, id, {x, y})); return id; });
  const wire = (a, p, b, q) => { const [A, B] = [[a, p], [b, q]].map(([id, pin]) => { const f = doc.ports(id).find((r) => r.id === pin); assert.ok(f, `${id}.${pin}`); return f.position; }); return stack.addWire({from: {componentId: a, portId: p}, to: {componentId: b, portId: q}, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]}); };
  return {doc, stack, tools, at, wire, ports: (id) => doc.ports(id).map((p) => p.id)};
}

test('a paleta insere a variante trifásica no desenho unifilar e só o que o fluxo resolve', () => {
  const uni = {id: 'SEP1', analysis: 'power-flow', representation: 'positive', drawing: 'uni'};
  assert.equal(defaultVariant('cpl_dc', uni), 'cpl_ac3'); assert.equal(defaultVariant('vsine', uni), 'vsine3p'); assert.equal(defaultVariant('isine', uni), null);
  assert.equal(defaultVariant('vsine', {...uni, analysis: 'transient'}), 'vsine3p'); assert.equal(defaultVariant('vsine', {...uni, analysis: 'transient', drawing: 'conv'}), 'vsine');
  for (const t of ['vsine', 'cpl_dc', 'isine']) assert.equal(defaultVariant(t, null), t, 'fora de região nada muda');
});

test('inserção: aterrados por dentro, com a frequência da região; fora dela, os padrões antigos', () => {
  const k = scene({f_nom: 50}), of = (type) => k.doc.getComponent(k.at(type, 200, 200)).params;
  const pins = {equivalent_grid: ['S'], fault: ['F'], line: ['P', 'Q'], transformer3ph: ['H', 'X'], cpl_ac3: ['S'], switch: ['P', 'Q']};
  k.stack.setParam('SEP1', 'analysis', 'power-flow');
  for (const [type, want] of Object.entries(pins)) { if (type === 'fault') continue; assert.deepEqual(k.ports(k.at(type, 300, 200)), want, type); }
  assert.equal(of('equivalent_grid').f, '50'); assert.equal(of('cpl_ac3').f, '50'); assert.equal(of('transformer3ph').fn, '50'); assert.equal(of('line').fX, '50');
  const e = scene({mode: 'emt', representation: 'abc', analysis: 'transient'}); assert.deepEqual(e.ports(e.at('fault', 300, 200)), pins.fault);
  assert.deepEqual(k.tools.insertParams('transformer3ph', {x: 5000, y: 5000}), {}); assert.equal(reg.getType('equivalent_grid').params.grounding.default, 'pin'); assert.equal(reg.getType('cpl_ac3').params.angle.default, 'ext');
});

test('caso típico com os valores de inserção: tensões normais e fluxo igual ao EMT, com linha longa e carga de potência constante', async () => {
  const k = scene(), [g, t, l, c] = [k.at('equivalent_grid', 40, 100), k.at('transformer3ph', 200, 80), k.at('line', 420, 110), k.at('cpl_ac3', 700, 200)];
  k.wire(g, 'S', t, 'H'); k.wire(t, 'X', l, 'P'); k.wire(l, 'Q', c, 'S');
  const diagram = k.doc.toJSON(), parts = await resolveComponents(model({diagram}), {}, {loader}), r = solveRegionFlow(parts, region([g, t, l, c])), p = solveRegionFlow(parts, region([g, t, l, c], {representation: 'positive'}));
  assert.ok(r.ok && p.ok, JSON.stringify(r.diagnostics)); assert.deepEqual(r.diagnostics, [], 'sem avisos'); r.buses.forEach((b, j) => { near(b.V / p.buses[j].V, 1, 1e-6); near(b.V / b.Vnom, 0.97, 0.06); });
  const dt = 5e-6, tStop = 0.5, {signals} = await runModel(model({diagram}, {simulation: {tStop, dt, decimation: 1}}), {}, {loader}), line = signals[`${c}.vab`], peak = (a, b) => Math.max(...line.slice(Math.round(a / dt), Math.round(b / dt)).map(Math.abs));
  const last = r.buses.find((b) => b.pins.includes(`${c}.a`)); near(phasor(line, dt).V / last.V, 1, 2e-3); near(peak(0.48, 0.5) / (Math.SQRT2 * last.V), 1, 5e-3, 'sem ressonância sustentada');
});

const GRID = {Vn: 13800, Scc: 100e6, xr: 8, z0z1: 2, grounding: 'solid'}, CP = {angle: 'int', Vn: 13800, Imax: 1e4, Vmin: 100, P: 3e6, Q: 1e6}, PER = {perphase: true, Pa: 0.6e6, Qa: 0.2e6, Pb: 1.2e6, Qb: 0.5e6, Pc: 1.5e6, Qc: 0.1e6};
const probes = (net) => PH.flatMap((k) => [C(`VM${k}`, 'voltmeter', {p: net + k, n: '0', v: `v${k}`}), C(`PR${k}`, 'probe', {u: `v${k}`}, {name: `v${k}`})]);
test('carga com ângulo próprio: por fase, em Δ, em Y, ZIP e geração, iguais ao fluxo também com desequilíbrio', async () => {
  const uneven = [C('R1', 'resistor', {p: 'xa', n: '0'}, {R: 60})], zip = {loadModel: 'zip', zp: 0.4, ip: 0.3, zq: 0.5, iq: 0};
  for (const [name, p, y] of [['Δ', {}], ['Y', {conn: 'Y'}, 1], ['Y por fase', {conn: 'Y', ...PER}, 1], ['Δ por fase', PER], ['ZIP', zip], ['ZIP em Y', {...zip, conn: 'Y'}, 1], ['gerador', {pdir: 'gen'}], ['só reativo', {pqmode: 'qonly', Q: 2e6}], ['fp', {pqmode: 'pf', FP: 0.8}]]) {
    const parts = [C('EQ', 'equivalent_grid', abc('g'), GRID), C('L', 'line', {...abc('g'), ...abc('x', '2')}, {lineModel: 'pi', grounding: 'solid', len: 8, C1: 1e-8, C0: 5e-9}), C('CP', 'cpl_ac3', {...abc('x'), ...(y ? {n: '0'} : {})}, {...CP, ...p}), ...uneven];
    const r = await flow(parts); assert.ok(r.ok, JSON.stringify(r.diagnostics)); assert.ok(r.buses[1].unbalance > 5e-3, name);
    const dt = 5e-6, {signals} = await runModel(model({netlist: {components: [...parts, ...probes('x')]}}, {simulation: {tStop: 0.3, dt, decimation: 1}}), {}, {loader}), b = r.buses.find((q) => q.pins.includes('CP.a'));
    PH.forEach((k, j) => { const e = phasor(signals[`v${k}`], dt); near(e.V / b.phases[j].V, 1, 2e-3, `${name} ${k}`); near(wrap(e.angle - b.phases[j].angle), 0, 0.15, `${name} ${k}`); });
  }
});

test('ângulo próprio: a janela de um ciclo rejeita componente contínua e harmônicas das duas sequências', () => {
  for (const N of [1200, 12000]) for (const [h, sign] of [[0, 1], [2, -1], [2, 1], [3, 1], [5, -1], [7, 1], [1, -1]]) {
    const dt = 1 / 60 / N, w = new AmpWindow(dt, 60, 64, 1); let lo = Infinity, hi = 0;
    for (let n = 1; n <= 3 * N; n++) { const t = 2 * Math.PI * n / N, V = w.pushVector(Math.cos(t + 0.3) + 0.1 * Math.cos(h * t), Math.sin(t + 0.3) + 0.1 * sign * Math.sin(h * t), t, 60); if (n > 2 * N) { lo = Math.min(lo, V); hi = Math.max(hi, V); near(w.delta, 0.3, 2e-4); } }
    near(lo, 1, 2e-4, `N ${N}, ordem ${h * sign}`); near(hi, 1, 2e-4, `N ${N}, ordem ${h * sign}`);
  }
});
test('ângulo próprio com tensão distorcida: a corrente harmônica e a contínua são só as da resistência de amortecimento, sem parcela em quadratura', async () => {
  const V1 = 11268, load = {...CP, P: 1e6, Q: 5e5}, G = dampingConductance(load, V1, 3), dt = 5e-6;
  for (const conn of ['delta', 'Y']) {
    const add = (k, j) => [C(`S1${k}`, 'vsine', {p: `n1${k}`, n: `n2${k}`}, {Vpk: V1, f: 60, phase: -120 * j}), C(`S2${k}`, 'vsine', {p: `n2${k}`, n: `n3${k}`}, {Vpk: 0.1 * V1, f: 120, phase: 120 * j}), C(`S0${k}`, 'vdc', {p: `n3${k}`, n: '0'}, {V: [0.02, -0.01, -0.01][j] * V1}),
      C(`A${k}`, 'ammeter', {p: `n1${k}`, n: `x${k}`, i: `i${k}`}), C(`P${k}`, 'probe', {u: `i${k}`}, {name: `i${k}`})];
    const {signals} = await runModel(model({netlist: {components: [...PH.flatMap(add), C('CP', 'cpl_ac3', {...abc('x'), ...(conn === 'Y' ? {n: '0'} : {})}, {...load, conn})]}}, {simulation: {tStop: 0.15, dt, decimation: 1}}), {}, {loader});
    PH.forEach((k, j) => {
      const x = signals[`i${k}`], N = Math.round(1 / 60 / dt), at = (h, ph) => { let p = 0, q = 0; for (let n = x.length - N; n < x.length; n++) { const a = h * W * n * dt + ph * Math.PI / 180; p += x[n] * Math.sin(a); q += x[n] * Math.cos(a); } return [2 * p / N, 2 * q / N]; };
      const [p2, q2] = at(2, 120 * j), [p1, q1] = at(1, -120 * j), dc = at(0, 90)[0] / 2;
      near(p2 / (0.1 * V1 * G), 1, 0.01, `${conn} ${k} 2ª ordem em fase`); near(q2 / (0.1 * V1 * G), 0, 0.01, `${conn} ${k} 2ª ordem em quadratura`); near(dc / (0.02 * V1 * G), [1, -0.5, -0.5][j], 0.01, `${conn} ${k} contínua`);
      near(1.5 * V1 * p1 / 1e6, 1, 2e-3); near(-1.5 * V1 * q1 / 5e5, 1, 5e-3);
    });
  }
});
test('ângulo próprio: Vn nula, negativa ou inválida é recusada, com o componente apontado', async () => {
  for (const conn of ['delta', 'Y']) {
    const parts = (Vn) => ({components: [C('CP', 'cpl_ac3', {...abc('x'), ...(conn === 'Y' ? {n: '0'} : {})}, {...CP, conn, Vn})], nets: []});
    for (const Vn of [0, -13800, 'x', Infinity]) assert.throws(() => expandCplAc(parts(Vn)), /CP: Vn .*maior que zero/, `${conn} ${Vn}`);
    assert.equal(expandCplAc(parts(13800)).components.filter((c) => c.type === 'resistor').length, 3);
  }
});

test('retorno interno da rede equivalente e da falta: igual ao pino ligado à terra, no fluxo e no EMT', async () => {
  const net = (solid) => { const own = solid ? {} : {n: '0'}, p = {grounding: solid ? 'solid' : 'pin'}; return [C('EQ', 'equivalent_grid', {...abc('g'), ...own}, {...GRID, ...p}), C('L', 'line', {...abc('g'), ...abc('x', '2')}, {lineModel: 'series', len: 8}), C('R', 'resistor3ph', abc('x'), {R: 200}), C('F', 'fault', {...abc('x'), ...own}, {faultType: 'ag', Rf: 0.1, Rg: 0.5, t_on: 0.05, ...p})]; };
  const [a, b] = [await flow(net(true), {analysis: 'short-circuit'}), await flow(net(false), {analysis: 'short-circuit'})]; assert.ok(a.ok && b.ok, JSON.stringify(a.diagnostics)); near(a.faults[0].phases[0].I, b.faults[0].phases[0].I, 1e-6); 
  const z = 13800 ** 2 / 100e6 / Math.sqrt(65), km = 8, R = z * 4 + km * (2 * 0.1 + 0.35) + 3 * (0.1 + 0.5), X = 8 * z * 4 + km * W * (2 * 1.2e-3 + 3.6e-3); near(a.faults[0].phases[0].I / (Math.sqrt(3) * 13800 / Math.hypot(R, X)), 1, 0.03, 'I = 3E/(2Z1 + Z0 + 3Zf), a menos da carga de 200 Ω');
  const run = async (solid) => (await runModel(model({netlist: {components: [...net(solid), ...probes('x')]}}, {simulation: {tStop: 0.1, dt: 1e-5, decimation: 1}}), {}, {loader})).signals;
  const [p, q] = [await run(true), await run(false)]; for (const k of PH) p[`v${k}`].forEach((v, j) => near(v, q[`v${k}`][j], 1e-6));
});

test('chave com comando próprio: estado inicial no fluxo; manobra e volta no EMT, com abertura no zero de corrente', async () => {
  const contacts = {p: 'ga', n: 'xa', p2: 'gb', n2: 'xb', p3: 'gc', n3: 'xc'}, net = (type, p) => [C('EQ', 'equivalent_grid', abc('g'), GRID), C('SW', type, contacts, {poles: '3', symbolStyle: 'timed', opening: 'zero', ...p}), C('R', 'resistor3ph', abc('x'), {R: 200})];
  const E = 13800 * Math.SQRT2 / S3, dt = 1e-5;
  for (const type of ['switch', 'switch_nc']) for (const contact0 of ['closed', 'open']) {
    const on = contact0 === 'closed', r = await flow(net(type, {contact0, tFlip: 0.05})); assert.ok(r.ok, JSON.stringify(r.diagnostics)); near(r.elements.find((e) => e.id === 'R').terminals[0].P / (on ? 13800 ** 2 / 200 : 1), on ? 1 : 0, 0.02, `${type} ${contact0}`);
    const {signals} = await runModel(model({netlist: {components: [...net(type, {contact0, tFlip: 0.05, tBack: 0.1}), ...probes('x')]}}, {simulation: {tStop: 0.15, dt, decimation: 1}}), {}, {loader});
    for (const k of PH) [[0, on], [0.05, !on], [0.1, on]].forEach(([t0, closed]) => near(Math.max(...signals[`v${k}`].slice(Math.round((t0 + 0.02) / dt), Math.round((t0 + 0.045) / dt)).map(Math.abs)) / E, closed ? 1 : 0, 0.02, `${type} ${contact0} ${k} ${t0}`));
  }
  await assert.rejects(runModel(model({netlist: {components: net('switch', {tFlip: 0.1, tBack: 0.05})}}), {}, {loader}), /SW: tBack \(0.05\) deve ser maior que tFlip/);
});

test('mensagem do motor com as portas desenhadas', () => {
  const comps = {LN1: {type: 'line', params: {view: 'uni', lineModel: 'pi'}}, FLT1: {type: 'fault', params: {view: 'uni'}}, L2: {type: 'line', params: {}}}, find = (id) => comps[id] ?? null;
  assert.equal(drawnPinMessage('modelo inválido: LN1.a: porta não conectada; LN1.b: porta não conectada; LN1.c2: porta não conectada; LN1.g: porta não conectada; L2.a: porta não conectada; X.a: porta não conectada', find),
    'modelo inválido: LN1.P: porta não conectada; LN1.Q: porta não conectada; LN1.G: porta não conectada; L2.a: porta não conectada; X.a: porta não conectada');
  assert.equal(drawnPinMessage('fastsim: modelo inválido: FLT1.n: porta não conectada (a falta ag exige o retorno de terra)', find), 'fastsim: modelo inválido: FLT1.Fn: porta não conectada (a falta ag exige o retorno de terra)');
  assert.equal(drawnPinMessage('outro erro', find), 'outro erro');
});

test('a seta do fluxo segue o fio, não o desvio curto junto ao pino', async () => {
  const k = scene({show_flow: true}), [g, t, c] = [k.at('equivalent_grid', 40, 100), k.at('transformer3ph', 300, 70), k.at('cpl_ac3', 600, 200)];
  const port = (id, pin) => k.doc.ports(id).find((p) => p.id === pin).position, [S, H] = [port(g, 'S'), port(t, 'H')]; assert.ok(Math.abs(S.y - H.y) <= 20 && S.y !== H.y);
  k.stack.addWire({from: {componentId: g, portId: 'S'}, to: {componentId: t, portId: 'H'}, vertices: [{x: H.x, y: S.y}]}); k.wire(t, 'X', c, 'S');
  const r = solveRegionFlow(await resolveComponents(model({diagram: k.doc.toJSON()}), {}, {loader}), region([g, t, c], {representation: 'positive'})); assert.ok(r.ok, JSON.stringify(r.diagnostics));
  const own = {...r, elements: r.elements.filter((e) => e.id !== g)};   // sem a fonte: o fio dela já traria o mesmo valor
  const labels = flowLabelPlan({...region([g, t, c], {representation: 'positive'}), showFlow: {enabled: true, buses: false, branches: true}}, own, {state: k.doc.state, registry: reg});
  const label = labels.find((l) => l.key === `${t}.1`);
  assert.deepEqual([label.arrow.dx, label.arrow.dy], [1, 0]);   // para a direita, ao longo do fio horizontal, e não para cima ou para baixo pelo desvio
  assert.ok(label.arrow.x < H.x && label.arrow.y === S.y && !label.lines[0].startsWith('→'));
  // porta sem fio: nenhuma seta solta; fio com desvios curtos junto ao pino: a seta fica no trecho longo; fio diagonal: segue a tangente
  const plan = (wires) => flowLabelPlan({...region([g, t, c], {representation: 'positive'}), showFlow: {enabled: true, buses: false, branches: true}}, own, {state: {...k.doc.state, wires}, registry: reg}).find((l) => l.key === `${t}.1`);
  assert.equal(plan([]).arrow, undefined);
  const wire = k.doc.state.wires.find((w) => w.to.componentId === t), via = (vertices) => plan(k.doc.state.wires.map((w) => (w === wire ? {...w, vertices} : w))).arrow;
  const short = via([{x: H.x - 6, y: S.y}, {x: H.x - 6, y: H.y}]);
  assert.ok(short.x < H.x - 6 && short.x > S.x && short.y === S.y, JSON.stringify(short));   // pula os dois desvios curtos e fica no trecho longo, sobre o fio
  const diagonal = via([{x: H.x - 30, y: S.y}]);
  assert.ok(diagonal.dx !== 0 && diagonal.dy !== 0 && Math.abs(Math.hypot(diagonal.dx, diagonal.dy) - 1) < 1e-9, JSON.stringify(diagonal));
});

test('fluxo na linha entre duas barras: cada valor junto da sua barra e nenhum repetido', async () => {
  const plan = async (params, edit = (r) => r) => {
    const k = scene({show_flow: true}), g = k.at('equivalent_grid', 40, 100), b1 = k.at('busbar', 240, 100, {}), l = k.at('line', 460, 100, {lineModel: 'impedance', ...params}), b2 = k.at('busbar', 760, 100, {}), c = k.at('cpl_ac3', 960, 100);
    const end = (id, pin) => ({componentId: id, portId: pin}), join = (a, b) => k.stack.addWire({from: end(...a), to: end(...b)}), ids = [g, l, c]; join([g, 'S'], [b1, 'U2b']); join([b1, 'U2t'], [l, 'P']); join([l, 'Q'], [b2, 'U2b']); join([b2, 'U2t'], [c, 'S']);
    const own = region(ids, {representation: 'positive'}), r = solveRegionFlow(await resolveComponents(model({diagram: k.doc.toJSON()}), {}, {loader}), own); assert.ok(r.ok, JSON.stringify(r.diagnostics));
    const at = (id, pin) => k.doc.ports(id).find((p) => p.id === pin).position;
    return {l, labels: flowLabelPlan({...own, showFlow: {enabled: true, buses: false, branches: true}}, edit(r, l), {state: k.doc.state, registry: reg}).filter((x) => x.key.startsWith(l + '.')), from: at(b1, 'U2t'), to: at(b2, 'U2b')};
  };
  const {l, labels, from, to} = await plan({R1t: '2', X1t: '4'}); assert.deepEqual(labels.map((x) => x.key), [`${l}.1`, `${l}.2`]); assert.notDeepEqual(labels[0].lines, labels[1].lines);
  assert.ok(Math.abs(labels[0].x - from.x) < 20, 'a ponta de envio junto da primeira barra'); assert.ok(Math.abs(labels[1].x + labels[1].w - to.x) < 20, 'a de recepção junto da segunda'); for (const [x, px] of [[labels[0], from.x + 10], [labels[1], to.x - 10]]) assert.deepEqual(x.arrow, {x: px, y: x.arrow.y, dx: 1, dy: 0}, 'a seta sobre o fio, junto da barra');
  // sem diferença entre as pontas, uma vez só, na de envio
  const lossless = await plan({R1t: '2', X1t: '4'}, (r, id) => ({...r, elements: r.elements.map((e) => (e.id === id ? {...e, terminals: [e.terminals[0], {...e.terminals[1], P: -e.terminals[0].P, Q: -e.terminals[0].Q}]} : e))}));
  assert.deepEqual(lossless.labels.map((x) => x.key), [`${lossless.l}.1`]);
});
