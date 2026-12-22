// Etapa B4: origem das conversões para pu (valor, unidade e base de origem) guardada na região, no JSON e no EVLM, e conferida pelo validador.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry, createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {parseConversion, formatConversion, conversionToSI, rebaseConversion, checkConversions, puOf} from '../assets/js/editor/region-conversions.js';
import {normalizeRegion} from '../assets/js/editor/regions.js';
import {regionFromComponent, componentFromRegion} from '../assets/js/editor/region-component.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {regionMessage} from '../assets/js/editor/region-messages.js';

const reg = createRegistry([fastsimDomain]);
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const W = 2 * Math.PI * 60;

test('grammar: parse and format are inverse; invalid texts and non-positive numbers are refused', () => {
  const c = parseConversion('R1.R=0.05pu@100e6/13800');
  assert.deepEqual(c, {component: 'R1', param: 'R', value: 0.05, unit: 'pu', Sb: 100e6, Vb: 13800});
  assert.deepEqual(parseConversion(formatConversion(c)), c);
  assert.equal(parseConversion('L1.L=8%@50e6/13800').unit, '%');
  for (const bad of ['', 'R1=0.05pu@1/1', 'R1.R=0pu@100e6/13800', 'R1.R=0.05pu@0/13800', 'R1.R=0.05ohm@100e6/13800', 'R1.R=0.05pu@100e6', 'R1.R=-1pu@1/1']) assert.equal(parseConversion(bad), null, bad);
});

test('numerics: R = z·Zb; L = z·Zb/ωL; C = 1/(ω·z·Zb); percent is divided by 100 first', () => {
  const Zb = 13800 ** 2 / 100e6;   // 1.9044 ohm (the proposal table)
  near(Zb, 1.9044);
  near(conversionToSI(parseConversion('R1.R=0.05pu@100e6/13800'), 'resistor', {fNom: 60}), 0.05 * 1.9044);
  const Zb50 = 13800 ** 2 / 50e6;
  near(conversionToSI(parseConversion('L1.L=8%@50e6/13800'), 'inductor', {fNom: 60}), 0.08 * Zb50 / W);
  near(conversionToSI(parseConversion('C1.C=2pu@100e6/13800'), 'capacitor', {fNom: 60}), 1 / (W * 2 * Zb));
  near(puOf(parseConversion('L1.L=8%@50e6/13800')), 0.08);
  assert.equal(conversionToSI(parseConversion('R1.R=1pu@1e6/1000'), 'inductor', {fNom: 60}), null, 'R is not an inductor parameter');
  assert.equal(conversionToSI(parseConversion('L1.L=1pu@1e6/1000'), 'inductor', {fNom: 0}), null, 'inductance needs a frequency');
});

test('rebase: physical keeps the SI value (8% on 50 MVA is 0.16 pu on 100 MVA); reinterpret keeps the pu number', () => {
  const c = parseConversion('L1.L=8%@50e6/13800'), f = {fNom: 60};
  const phys = rebaseConversion(c, {Sb: 100e6, Vb: 13800});
  near(phys.value, 0.16); assert.deepEqual([phys.unit, phys.Sb], ['pu', 100e6]);
  near(conversionToSI(phys, 'inductor', f), conversionToSI(c, 'inductor', f), 1e-12);
  const other = rebaseConversion(c, {Sb: 100e6, Vb: 6900});   // other voltage: (13800/6900)^2 = 4 times the number
  near(other.value, 0.08 * 2 * 4); near(conversionToSI(other, 'inductor', f), conversionToSI(c, 'inductor', f), 1e-12);
  const re = rebaseConversion(c, {Sb: 100e6, Vb: 13800}, {mode: 'reinterpret'});
  near(re.value, 0.08);
  near(conversionToSI(re, 'inductor', f) / conversionToSI(c, 'inductor', f), 50e6 / 100e6, 1e-12);
  const cap = parseConversion('C1.C=1pu@50e6/13800');
  near(conversionToSI(rebaseConversion(cap, {Sb: 100e6, Vb: 6900}), 'capacitor', f), conversionToSI(cap, 'capacitor', f), 1e-12);
  assert.throws(() => rebaseConversion(c, {Sb: 0, Vb: 1}));
  assert.throws(() => rebaseConversion(c, {Sb: 1, Vb: 1}, {mode: 'x'}));
});

const region = (extra) => normalizeRegion({id: 'S', rect: {x: 0, y: 0, w: 400, h: 300}, members: ['R1', 'L1', 'C1'], Sbase: 100e6, fNom: 60, ...extra});

test('normalizeRegion: conversions are optional, sorted, validated and never change older regions', () => {
  assert.equal(region({}).region.conversions, undefined);
  const ok = region({conversions: [parseConversion('R1.R=0.05pu@100e6/13800'), parseConversion('C1.C=2pu@100e6/13800')]});
  assert.deepEqual(ok.diagnostics, []);
  assert.deepEqual(ok.region.conversions.map((c) => `${c.component}.${c.param}`), ['C1.C', 'R1.R']);
  const bad = region({conversions: [{component: 'R1', param: 'R', value: -1, unit: 'pu', Sb: 1, Vb: 1}, parseConversion('R1.R=1pu@1/1'), parseConversion('R1.R=2pu@1/1'), 'texto']});
  assert.deepEqual(bad.diagnostics.map((d) => d.code).sort(), ['region-conversion-duplicate', 'region-conversion-invalid', 'region-conversion-invalid']);
});

test('JSON round trip keeps the conversions; the default writes an empty list', () => {
  const doc = createDocument({domain: 'fastsim', registry: reg}), st = createCommandStack(doc);
  const {region: r} = region({conversions: [parseConversion('R1.R=0.05pu@100e6/13800')]});
  st.addComponent({id: 'S', ...componentFromRegion(r)});
  const back = regionFromComponent(fromJSON(JSON.parse(JSON.stringify(doc.toJSON())), reg).state.components.find((c) => c.id === 'S'));
  assert.deepEqual(back.diagnostics, []);
  assert.deepEqual(back.region.conversions, r.conversions);
  assert.equal(componentFromRegion(region({}).region).params.conversions, '[]');
});

const comps = (R = 0.09522, L = 0.0004) => [{id: 'R1', type: 'resistor', params: {R}, pins: {p: 'a', n: 'b'}}, {id: 'L1', type: 'inductor', params: {L}, pins: {p: 'b', n: 'c'}}, {id: 'C1', type: 'capacitor', params: {C: 'expr'}, pins: {p: 'c', n: 'gnd'}}];
const codes = (conv, cs = comps(), zone = () => null) => checkConversions(region({conversions: conv.map(parseConversion)}).region, cs, {zoneBase: zone}).map((d) => d.code);

test('check: consistent record is silent; edits, bases and unsupported targets are diagnosed', () => {
  assert.deepEqual(codes(['R1.R=0.05pu@100e6/13800']), []);
  assert.deepEqual(codes(['R1.R=0.05pu@100e6/13800'], comps(0.1)), ['conversion-value-diverges']);
  assert.deepEqual(codes(['R9.R=1pu@100e6/13800']), ['conversion-component-unknown']);
  assert.deepEqual(codes(['R1.L=1pu@100e6/13800']), ['conversion-param-unsupported']);
  assert.deepEqual(codes(['C1.C=2pu@100e6/13800']), ['conversion-param-not-numeric']);
  assert.deepEqual(codes(['R1.R=0.05pu@100e6/13800'], comps(), () => ({Vb: 6900})), ['conversion-base-changed'], 'zone base differs from the origin');
  assert.deepEqual(codes(['R1.R=0.05pu@50e6/13800'], comps(0.05 * 13800 ** 2 / 50e6)), ['conversion-base-changed'], 'region Sb differs from the origin');
});

const NET = ['evlm 1', 'model rede', '  netlist', '    G = vdc(p=a, n=gnd, V=1)', '    R1 = resistor(p=a, n=b, R=0.09522)', '    L1 = inductor(p=b, n=gnd, L=0.0008082524629978814)', '  end'];
const text = (args) => [...NET, '  drawings', `    SEP1 = sep_region(members=['G', 'R1', 'L1'], V_base=13800, S_base=100e6, ${args}x=0, y=0)`, '  end', 'end', ''].join('\n');
const issues = (args, lang = 'en') => validateEvlm(text(args), {lang, engine: FASTSIM_ENGINE}).issues;

test('EVLM: conversions are read, printed back and saved byte for byte; a region without them prints as before', () => {
  const t = text("conversions=['R1.R=0.05pu@100e6/13800', 'L1.L=0.16pu@100e6/13800'], ");
  const doc = createEvlmDocument(t);
  assert.equal(doc.text, t);
  assert.deepEqual(doc.view.problems, {syntax: [], validation: [], engine: []});
  const c = doc.view.model.diagram.components.find((x) => x.id === 'SEP1');
  assert.equal(c.params.conversions, '["R1.R=0.05pu@100e6/13800","L1.L=0.16pu@100e6/13800"]');
  assert.match(printEvlmModel(doc.view.model).text, /conversions=\['R1\.R=0\.05pu@100e6\/13800',\s+'L1\.L=0\.16pu@100e6\/13800'\]/);
  assert.ok(!/conversions/.test((printEvlmModel(createEvlmDocument(text('')).view.model).text.split('drawings')[1]) ?? ''));
});

test('EVLM validator: a consistent record is silent; divergence and base change are W208, bad texts are E121, unknown targets E122; three languages', () => {
  assert.deepEqual(issues("conversions=['R1.R=0.05pu@100e6/13800'], "), []);
  assert.deepEqual(issues("conversions=['L1.L=0.16pu@100e6/13800'], ").map((i) => i.code), [], 'L: 0.16 pu x 1.9044 / (2π60) = 0.000808...');
  const diverge = issues("conversions=['R1.R=0.06pu@100e6/13800'], ");
  assert.deepEqual(diverge.map((i) => [i.code, i.severity]), [['W208', 'warning']]);
  assert.match(diverge[0].message, /edited after the conversion/);
  assert.match(issues("conversions=['R1.R=0.06pu@100e6/13800'], ", 'es')[0].message, /editado después/);
  assert.match(issues("conversions=['R1.R=0.06pu@100e6/13800'], ", 'pt-BR')[0].message, /editado depois/);
  const both = FASTSIM_ENGINE.checkBases([{id: 'SEP1', rect: {x: 0, y: 0, w: 400, h: 300}, members: ['R1'], Sbase: 100e6, conversions: ['R1.R=0.05pu@50e6/13800']}], [{id: 'R1', type: 'resistor', params: {R: 0.09522}, pins: {p: 'a', n: 'b'}}], ['gnd'], 'en');
  assert.deepEqual(both.map((d) => d.code).sort(), ['conversion-base-changed', 'conversion-value-diverges'], 'diverges and the base differs from the region');
  assert.deepEqual(issues("conversions=['R1.R=0.05pu@50e6/13800'], ").map((i) => i.code), ['W208'], 'the validator reports one warning per kind on the line');
  assert.deepEqual(issues("conversions=['R1.R=bad'], ").map((i) => i.code), ['E121']);
  assert.deepEqual(issues("conversions=['G.V=1pu@100e6/13800'], ").map((i) => i.code), ['E122']);
  assert.deepEqual(issues("conversions=['R9.R=1pu@100e6/13800'], ").map((i) => i.code), ['E122']);
});

test('messages exist in the three languages for every conversion code', () => {
  for (const code of ['region-conversion-invalid', 'region-conversion-duplicate', 'conversion-component-unknown', 'conversion-param-unsupported', 'conversion-param-not-numeric', 'conversion-value-diverges', 'conversion-base-changed']) {
    const t = ['pt-BR', 'en', 'es'].map((l) => regionMessage({code, entry: 'e', ref: 'R1.R', component: 'R1', type: 'x', value: 'v', current: 1, expected: 2, from: 'a', to: 'b'}, l));
    assert.equal(new Set(t).size, 3, code);
    for (const x of t) assert.ok(!x.includes('{'), `${code}: ${x}`);
  }
});

test('reference values (independently computed): Zb, R, L, C and the rebase factors', () => {
  near(conversionToSI(parseConversion('R1.R=0.05pu@100e6/13800'), 'resistor', {fNom: 60}), 0.09522);
  near(conversionToSI(parseConversion('L1.L=8%@50e6/13800'), 'inductor', {fNom: 60}), 8.0825e-4, 1e-4);
  near(conversionToSI(parseConversion('C1.C=2pu@100e6/13800'), 'capacitor', {fNom: 60}), 6.9644e-4, 1e-4);
  near(rebaseConversion(parseConversion('L1.L=0.08pu@50e6/13800'), {Sb: 100e6, Vb: 6900}).value, 0.64);
  near(rebaseConversion(parseConversion('L1.L=0.08pu@50e6/13800'), {Sb: 100e6, Vb: 13800}).value, 0.16);
});
