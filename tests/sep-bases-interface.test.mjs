// Etapa B3: modelo do painel de bases (relatório sobre a netlist do editor) e o painel de DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, descriptorPorts} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {regionFromComponent} from '../assets/js/editor/region-component.js';
import {basesReport, netlistForBases, formatVoltage, formatCurrent} from '../assets/js/editor/region-bases-model.js';
import {regionSummary} from '../assets/js/editor/view/region-view.js';

const reg = createRegistry([fastsimDomain]);
const electrical = (type, pin, params) => { const d = reg.hasType(type) ? reg.getType(type) : null; return !!d && descriptorPorts(d, params).some((p) => p.id === pin && p.domain === 'electrical'); };
const text = (args) => ['evlm 1', 'model rede', '  netlist', '    G = vdc(p=a, n=gnd, V=1)', '    L1 = resistor(p=a, n=b, R=1)',
  '    T1 = transformer3ph(A=b, B=b, C=b, a=c, b=c, c=c, N=n1, n=n2, n1=230, n2=69)', '    R2 = resistor(p=c, n=gnd, R=1)', '  end', '  drawings',
  `    SEP1 = sep_region(members=['G', 'L1', 'T1', 'R2'], V_base=230e3, S_base=100e6, ${args}x=0, y=0)`, '  end', 'end', ''].join('\n');
const report = (args, lang = 'pt-BR') => {
  const model = {...createEvlmDocument(text(args)).view.model};
  const {region} = regionFromComponent(model.diagram.components.find((c) => c.id === 'SEP1'));
  return {region, report: basesReport(region, toNetlist(model, reg), {lang, isElectrical: electrical})};
};

test('the netlist is converted: ground nets become the reference and turns become numbers', () => {
  const nl = toNetlist({...createEvlmDocument(text('')).view.model}, reg), {comps, reference} = netlistForBases(nl);
  assert.ok(reference.size >= 1 && comps.every((c) => c.type !== 'ground'));
  assert.deepEqual(comps.find((c) => c.id === 'T1').params.n1, 230);
});

test('report: zones with Vb, Zb and Ib as text, one bus per net in the choices, nothing declared means no zones', () => {
  const none = report('');
  assert.equal(none.report.declared, false);
  assert.deepEqual(none.report.zones, []);
  assert.ok(none.report.choices.includes('G.p') && none.report.choices.includes('R2.p'));
  assert.equal(new Set(none.report.choices).size, none.report.choices.length);
  assert.ok(!none.report.choices.includes('T1.B'), 'T1.B shares the net of T1.A');
  const r = report("anchor='G.p', ").report;
  assert.equal(r.declared, true);
  assert.deepEqual(r.zones.map((z) => [z.text.Vb, z.text.Zb, z.source]), [['230 kV', '529 Ω', 'anchor'], ['69 kV', '47.61 Ω', 'propagated']]);
  assert.match(r.zones[1].text.Ib, /^836\.7/);
});

test('report: neutrals of a Y-Y transformer add no zone and no message; messages come in the chosen language', () => {
  const r = report("anchor='G.p', ").report;
  assert.equal(r.zones.length, 2);
  assert.deepEqual(r.messages, []);
  const warn = (lang) => report("anchor='G.p', bases=['R2.p=60e3'], ", lang).report.messages[0];
  assert.deepEqual([warn('pt-BR').severity, warn('en').severity], ['warning', 'warning']);
  assert.match(warn('en').text, /residual ratio/); assert.match(warn('es').text, /relación residual/);
  assert.equal(report("anchor='X.p', ").report.messages[0].severity, 'error');
});

test('formatting: kV or V as the region unit, and kA for large currents', () => {
  assert.equal(formatVoltage(13800, 'kV'), '13.8 kV');
  assert.equal(formatVoltage(13800, 'V'), '13800 V');
  assert.equal(formatCurrent(836.7395), '836.74 A');
  assert.equal(formatCurrent(12500), '12.5 kA');
});

test('region header: base voltage and single-phase mark only when set, so old headers are unchanged', () => {
  const {region} = report('');
  assert.equal(regionSummary(region, 'en'), 'Steady-state phasor · positive seq. · 60 Hz · 100 MVA · 230 kV');
  const single = report("phases=single, ").region;
  assert.equal(regionSummary(single, 'en'), 'Steady-state phasor · positive seq. · 60 Hz · 100 MVA · 230 kV · 1φ');
  const plain = {...region, Vbase: null};
  assert.equal(regionSummary(plain, 'en'), 'Steady-state phasor · positive seq. · 60 Hz · 100 MVA');
});

// ---- regressão: só pinos elétricos de potência são barras, e a pergunta usa os pinos efetivos da instância ----
const region = (members, base = {}) => ({id: 'S', members, Sbase: 100e6, Vbase: 230e3, units: {voltage: 'kV'}, base: {phases: 'three', anchor: 'G.p', points: [], decisions: [], ...base}});
const T3 = (extra = {}) => ({id: 'T1', type: 'transformer3ph', ports: {A: 'n1', B: 'n1', C: 'n1', a: 'n2', b: 'n2', c: 'n2', ...extra.ports}, params: {windings: '2', n1: '230', n2: '69', n3: '13.8', conn1: 'Y', conn2: 'Y', conn3: 'Y', ...extra.params}});
const SRC = {id: 'G', type: 'vdc', ports: {p: 'n1', n: 'gnd'}, params: {}}, GND = {id: 'GND1', type: 'ground', ports: {p: 'gnd'}, params: {}};
const MOTOR = (id, shaft) => ({id, type: 'induction_motor', ports: {a: 'n2', b: 'n2', c: 'n2', shaft}, params: {}});
const rep = (comps, r) => basesReport(r, {components: [SRC, GND, ...comps]}, {isElectrical: electrical});

test('regression: a mechanical shaft is not a bus, so it creates no zone and no error', () => {
  const alone = rep([T3(), MOTOR('M', 'mech1')], region(['G', 'T1', 'M']));
  assert.deepEqual(alone.messages, [], JSON.stringify(alone.messages));
  assert.deepEqual(alone.zones.map((z) => z.text.Vb), ['230 kV', '69 kV']);
  const coupled = rep([T3(), MOTOR('M', 'mech1'), MOTOR('M2', 'mech1')], region(['G', 'T1', 'M', 'M2']));
  assert.deepEqual(coupled.messages, []);
  assert.equal(coupled.zones.length, 2);
  assert.ok(!coupled.choices.some((p) => p.endsWith('.shaft')) && !coupled.pins.has('M.shaft'));
});

test('regression: control signals and thermal ports are not buses either', () => {
  const pmsm = {id: 'P', type: 'pmsm', ports: {a: 'n2', b: 'n2', c: 'n2', shaft: 'mech2', theta: 'sig'}, params: {}};
  const gain = {id: 'K', type: 'gain', ports: {u: 'sig', y: 'sig2'}, params: {}};
  const sw = {id: 'Q', type: 'igbt', ports: {c: 'n2', e: 'gnd', g: 'gate', j: 'heat'}, params: {}};
  const heat = {id: 'Q2', type: 'igbt', ports: {c: 'n2', e: 'gnd', g: 'gate2', j: 'heat'}, params: {}};
  const r = rep([T3(), pmsm, gain, sw, heat], region(['G', 'T1', 'P', 'K', 'Q', 'Q2']));
  assert.deepEqual(r.messages, [], JSON.stringify(r.messages));
  assert.equal(r.zones.length, 2);
  for (const pin of ['P.shaft', 'P.theta', 'K.u', 'K.y', 'Q.g', 'Q.j', 'Q2.j']) assert.ok(!r.choices.includes(pin) && !r.pins.has(pin), pin);
});

test('regression: ports that depend on the parameters are read for the instance (third winding, delta without neutral)', () => {
  const tertiary = {ports: {t1: 'n3', t2: 'n3', t3: 'n3'}, params: {windings: '3'}};
  const r = rep([T3(tertiary)], region(['G', 'T1']));
  assert.deepEqual(r.messages, []);
  assert.deepEqual(r.zones.map((z) => z.text.Vb), ['230 kV', '69 kV', '13.8 kV']);
  assert.ok(r.choices.includes('T1.t1'), 'the tertiary bus can be picked');
  const two = rep([T3({ports: {t1: 'n3'}})], region(['G', 'T1']));   // windings=2: t1 does not exist for this instance, so it is ignored
  assert.equal(two.zones.length, 2);
  assert.ok(!two.choices.includes('T1.t1'));
  assert.equal(electrical('transformer3ph', 'N', {conn1: 'D'}), false, 'a delta primary has no neutral pin');
});

// ---- rótulos de Vb sobre as barras ----
import {baseLabelPlan} from '../assets/js/editor/region-bases-model.js';
test('labels: one Vb per bus at its pin, only for resolved zones, in the region voltage unit', () => {
  const {region, report: rp} = report("anchor='G.p', ");
  const where = {'G.p': {x: 10, y: 20}, 'R2.p': {x: 300, y: 40}};
  const plan = baseLabelPlan(region, rp, (id, pin) => where[`${id}.${pin}`] ?? null);
  assert.deepEqual(plan.map((l) => [l.pin, l.x, l.y, l.text]), [['G.p', 10, 20, '230 kV'], ['R2.p', 300, 40, '69 kV']]);
  assert.deepEqual(baseLabelPlan({...region, units: {voltage: 'V'}}, rp, (id, pin) => where[`${id}.${pin}`] ?? null).map((l) => l.text), ['230000 V', '69000 V']);
  assert.deepEqual(baseLabelPlan(region, rp, () => null), [], 'pin without position: no label');
  const none = report('');   // nothing declared: no label
  assert.deepEqual(baseLabelPlan(none.region, none.report, () => ({x: 0, y: 0})), []);
  const bad = report("anchor='X.p', ");   // unknown anchor: no resolved zone, no label
  assert.deepEqual(baseLabelPlan(bad.region, bad.report, () => ({x: 0, y: 0})), []);
});

test('base labels: nearby buses (5 px apart, same y) never overlap; far ones stay level', async () => {
  const mk = () => { const el = {attrs: {}, kids: [], setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.kids.push(...c); }, replaceChildren() { this.kids = []; }}; return el; };
  globalThis.document = {createElementNS: () => mk()};
  try {
    const {createBaseLabelLayer} = await import('../experiments/fast-sim/base-labels.js');
    const svg = mk(), layer = createBaseLabelLayer({svg});
    layer.redraw([{pin: 'A.p', zone: 'z1', x: 100, y: 50, text: '230 kV'}, {pin: 'B.p', zone: 'z1', x: 105, y: 50, text: '230 kV'}, {pin: 'C.p', zone: 'z2', x: 400, y: 50, text: '69 kV'}]);
    const ys = layer.group.kids.map((t) => Number(t.attrs.y));
    assert.equal(ys[0], 44); assert.equal(ys[1], 33, 'second label moves up when its box would overlap'); assert.equal(ys[2], 44, 'far label stays level');
  } finally { delete globalThis.document; }
});
