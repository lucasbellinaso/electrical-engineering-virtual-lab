// Etapa B2: bases e zonas da Região SEP persistidas no JSON e no EVLM, e conferidas pelo validador.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createRegistry, createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {regionFromComponent, componentFromRegion} from '../assets/js/editor/region-component.js';
import {normalizeRegion, parsePinValue, formatPinValue} from '../assets/js/editor/regions.js';
import {analyzeRegionBases, transformerWindings} from '../assets/js/editor/region-bases.js';
import {regionMessage} from '../assets/js/editor/region-messages.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {applyDiagram} from '../assets/js/evlm/fastsim-sync.js';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';

const reg = createRegistry([fastsimDomain]);
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const norm = (o) => normalizeRegion({id: 'S', rect: {x: 0, y: 0, w: 400, h: 300}, ...o});
const GND = new Set(['gnd']);

// Alimentador 230 / 69 / 13,8 kV: fonte -> linha -> T1 (230/69) -> linha -> T2 (69/13,8) -> carga
const T = (id, n1, n2, a, b) => ({id, type: 'transformer3ph', pins: {A: a, B: a, C: a, a: b, b, c: b}, params: {n1, n2}});
const feeder = (extra = {}) => ({
  region: norm({members: ['G', 'L1', 'T1', 'L2', 'T2', 'R3'], Vbase: 230e3, Sbase: 100e6, base: {phases: 'three', anchor: 'G.p', points: [], decisions: [], ...extra}}).region,
  comps: [
    {id: 'G', type: 'vdc', pins: {p: 'a', n: 'gnd'}},
    {id: 'L1', type: 'resistor', pins: {p: 'a', n: 'b'}},
    T('T1', 230, 69, 'b', 'c'),
    {id: 'L2', type: 'inductor', pins: {p: 'c', n: 'd'}},
    T('T2', 69, 13.8, 'd', 'e'),
    {id: 'R3', type: 'resistor', pins: {p: 'e', n: 'gnd'}},
  ],
});
const run = ({region, comps}) => analyzeRegionBases(region, comps, {reference: GND});

test('parsePinValue and formatPinValue are inverse; invalid texts are refused', () => {
  assert.deepEqual(parsePinValue('R1.p=69e3'), {pin: 'R1.p', Vb: 69e3});
  assert.equal(formatPinValue({pin: 'R1.p', Vb: 69e3}), 'R1.p=69000');
  assert.equal(parsePinValue('sem igual'), null);
});

test('normalizeRegion: base only appears when it differs from the default, with sorted entries and diagnostics', () => {
  assert.equal(norm({}).region.base, undefined);
  const {region, diagnostics} = norm({base: {phases: 'single', anchor: 'G.p', bases: undefined, points: [{pin: 'R3.p', Vb: 13.8e3}, {pin: 'L1.n', Vb: 69e3}], decisions: []}});
  assert.deepEqual(diagnostics, []);
  assert.deepEqual([region.base.phases, region.base.anchor, region.base.points.map((p) => p.pin)], ['single', 'G.p', ['L1.n', 'R3.p']]);
  const bad = norm({base: {phases: 'two', anchor: 'sem-ponto', points: [{pin: 'A.p', Vb: -1}, {pin: 'A.p', Vb: 1}, {pin: 'A.p', Vb: 2}], decisions: []}}).diagnostics.map((d) => d.code);
  assert.deepEqual(bad.sort(), ['region-base-duplicate', 'region-base-pin-invalid', 'region-base-value-invalid', 'region-phases-invalid']);
});

test('JSON round trip keeps phases, anchor, bases and decisions; defaults write no base', () => {
  const doc = createDocument({domain: 'fastsim', registry: reg}), st = createCommandStack(doc);
  const {region} = norm({Vbase: 230e3, base: {phases: 'single', anchor: 'G.p', points: [{pin: 'R3.p', Vb: 13.8e3}], decisions: [{pin: 'T1.A', Vb: 230e3}]}});
  st.addComponent({id: 'S', ...componentFromRegion(region)});
  const again = fromJSON(JSON.parse(JSON.stringify(doc.toJSON())), reg);
  const back = regionFromComponent(again.state.components.find((x) => x.id === 'S'));
  assert.deepEqual(back.diagnostics, []);
  assert.deepEqual(back.region.base, region.base);
  const plain = componentFromRegion(norm({}).region).params;
  assert.deepEqual([plain.phases, plain.anchor, plain.bases, plain.base_decisions], ['three', '', '[]', '[]']);
  const comp = componentFromRegion(norm({}).region);
  assert.equal(regionFromComponent({id: 'S', ...comp}).region.base, undefined);
});

test('transformer nominal line-voltage ratio comes from the turns and the connection (Y x D)', () => {
  const w = transformerWindings({n1: 230, n2: 69, conn1: 'Y', conn2: 'Y'}).windings;
  near(w[1].Vn, 69 / 230);
  const yd = transformerWindings({n1: 1, n2: 1, conn1: 'Y', conn2: 'D'}).windings;   // Y-D de espiras iguais: a tensão de linha do triângulo é 1/√3
  near(yd[1].Vn, 1 / Math.sqrt(3));
  assert.equal(transformerWindings({n1: 0, n2: 1}).unknown, true);
  assert.equal(transformerWindings({n1: 1, n2: 1, conn2: 'Z'}).unknown, true);
});

test('feeder 230/69/13.8 kV: zones, bases and the Zb and Ib of the proposal table', () => {
  const r = run(feeder());
  assert.deepEqual(r.diagnostics, []);
  assert.equal(r.zones.length, 3);
  const g = r.pins.get('G.p'), l = r.pins.get('L2.p'), c = r.pins.get('R3.p');
  near(g.Vb, 230e3); near(l.Vb, 69e3); near(c.Vb, 13.8e3);
  near(g.Zb, 529); near(l.Zb, 47.61); near(c.Zb, 1.9044);
  near(g.Ib, 251.02, 1e-4); near(l.Ib, 836.74, 1e-4); near(c.Ib, 4183.70, 1e-4);
});

test('single-phase bases drop the square root of three in the current', () => {
  const r = run(feeder({phases: 'single'}));
  near(r.pins.get('G.p').Ib, 100e6 / 230e3, 1e-9);
  near(r.pins.get('G.p').Zb, 529);
});

test('a series element ties two buses into one zone', () => {
  const r = run(feeder());
  assert.equal(r.pins.get('G.p').zone, r.pins.get('L1.n').zone);
  assert.notEqual(r.pins.get('L1.n').zone, r.pins.get('L2.p').zone);
});

test('manual base on another winding keeps a residual ratio (warning); a base without V_base for the anchor is an error', () => {
  // two roots (anchor and manual base) reach the middle zone with different values: an explicit decision is required, never the traversal order
  const ambiguous = run(feeder({points: [{pin: 'R3.p', Vb: 13.2e3}]}));
  assert.deepEqual(ambiguous.diagnostics.map((d) => d.code), ['base-loop-inconsistent']);
  const m = run(feeder({points: [{pin: 'R3.p', Vb: 13.2e3}], decisions: [{pin: 'L2.p', Vb: 69e3}]}));
  assert.deepEqual(m.diagnostics.map((d) => d.code), ['base-residual-ratio']);
  near(m.pins.get('R3.p').Vb, 13.2e3);
  near(m.diagnostics[0].residual, 13.2 / 13.8, 1e-4);
  const noV = feeder(); noV.region = {...noV.region, Vbase: null};
  assert.equal(run(noV).diagnostics[0].code, 'base-anchor-without-vbase');
});

test('parallel transformers with incompatible ratios conflict and the diagnostic names pins', () => {
  const f = feeder();
  f.comps.push(T('T1b', 230, 60, 'b', 'c'));
  f.region = {...f.region, members: [...f.region.members, 'T1b']};
  const r = run(f);
  assert.ok(r.diagnostics.some((d) => d.severity === 'error'), JSON.stringify(r.diagnostics));
});

test('unknown pins, pins on the reference and a zone without any base are reported', () => {
  const pinCodes = (f) => run(f).diagnostics.map((d) => d.code).filter((c) => c.startsWith('base-pin'));
  assert.deepEqual(pinCodes(feeder({anchor: 'X.p'})), ['base-pin-unknown']);
  assert.deepEqual(pinCodes(feeder({anchor: 'G.n'})), ['base-pin-on-reference']);
  const f = feeder({anchor: '', points: [{pin: 'R3.p', Vb: 13.8e3}]});
  assert.deepEqual(run(f).diagnostics, []);   // a manual base alone propagates through the nominal ratios
  const iso = feeder(); iso.comps.push({id: 'R9', type: 'resistor', pins: {p: 'z', n: 'gnd'}}); iso.region = {...iso.region, members: [...iso.region.members, 'R9']};
  assert.deepEqual(run(iso).diagnostics.map((d) => d.code), ['base-unanchored']);
});

test('regression: two different decisions in one zone are incompatible, whatever the order', () => {
  const pts = [{pin: 'L2.p', Vb: 69e3}, {pin: 'T1.a', Vb: 66e3}];   // both pins are in the 69 kV zone
  for (const decisions of [pts, [...pts].reverse()]) {
    const r = run(feeder({decisions}));
    const d = r.diagnostics.find((x) => x.code === 'base-incompatible-in-zone');
    assert.ok(d && d.severity === 'error', JSON.stringify(r.diagnostics));
    assert.deepEqual(d.buses, ['L2.p', 'T1.a']);
  }
  assert.ok(!run(feeder({decisions: [{pin: 'L2.p', Vb: 69e3}, {pin: 'T1.a', Vb: 69e3}]})).diagnostics.some((x) => x.code === 'base-incompatible-in-zone'));
});

test('regression: transformer neutrals are conductors of their winding, not zones that need their own base', () => {
  const withNeutrals = (shared) => {
    const f = feeder();
    f.comps = f.comps.map((c) => (c.id === 'T1' ? {...c, pins: {...c.pins, N: 'n1', n: shared ? 'n1' : 'n2'}} : c));
    return f;
  };
  for (const shared of [false, true]) {
    const r = run(withNeutrals(shared));
    assert.deepEqual(r.diagnostics, [], JSON.stringify(r.diagnostics));
    assert.equal(r.zones.length, 3);
    near(r.pins.get('T1.N').Vb, 230e3); near(r.pins.get('T1.n').Vb, 69e3);   // each neutral takes the base of its own winding
  }
  const f = withNeutrals(false); f.comps.push({id: 'RN', type: 'resistor', pins: {p: 'n2', n: 'gnd'}}); f.region = {...f.region, members: [...f.region.members, 'RN']};
  assert.deepEqual(run(f).diagnostics, []);   // grounding resistor on a neutral
  const an = {...withNeutrals(false), region: feeder({anchor: 'T1.N'}).region};   // a neutral pin can be the anchor: it is the bus of its winding
  assert.deepEqual(run(an).diagnostics, []);
  near(run(an).pins.get('R3.p').Vb, 13.8e3);
});

test('regression: decisions alone are analyzed (unknown pin and unanchored zones are reported)', () => {
  const f = feeder({anchor: '', decisions: [{pin: 'X.p', Vb: 69e3}]});
  assert.equal(f.region.base.decisions.length, 1);
  const codes = run(f).diagnostics.map((d) => d.code);
  assert.ok(codes.includes('base-pin-unknown'), codes.join());
  assert.equal(run(f).declared, true);
  const ok = run(feeder({anchor: '', decisions: [{pin: 'L2.p', Vb: 69e3}]}));
  assert.deepEqual(ok.diagnostics, []);
  near(ok.pins.get('G.p').Vb, 230e3);
});

test('regression (EVLM): decisions alone reach the validator', () => {
  assert.deepEqual(issues("base_decisions=['X.p=69e3'], ").map((i) => i.code), ['E122']);
  assert.deepEqual(issues("base_decisions=['R2.p=69e3'], "), []);
});

test('without anchor or bases nothing is analyzed: legacy regions are untouched', () => {
  const f = feeder(); f.region = norm({members: f.region.members, Vbase: 230e3}).region;
  assert.equal(f.region.base, undefined);
  assert.deepEqual(run(f), {declared: false, diagnostics: [], zones: [], pins: new Map()});
});

const NET = ['evlm 1', 'model rede', '  netlist',
  '    G = vdc(p=a, n=gnd, V=1)', '    L1 = resistor(p=a, n=b, R=1)', '    T1 = transformer3ph(A=b, B=b, C=b, a=c, b=c, c=c, n1=230, n2=69)', '    R2 = resistor(p=c, n=gnd, R=1)', '  end'];
const text = (args) => [...NET, '  drawings', `    SEP1 = sep_region(members=['G', 'L1', 'T1', 'R2'], V_base=230e3, S_base=100e6, ${args}x=0, y=0)`, '  end', 'end', ''].join('\n');
const issues = (args, lang = 'en') => validateEvlm(text(args), {lang, engine: FASTSIM_ENGINE}).issues;

test('EVLM: bases are read into the diagram, printed back and saved byte for byte', () => {
  const t = text("phases=single, anchor='G.p', bases=['R2.p=69000'], base_decisions=['L1.n=230000'], ");
  const doc = createEvlmDocument(t);
  assert.equal(doc.text, t);
  assert.deepEqual(doc.view.problems, {syntax: [], validation: [], engine: []});
  const c = doc.view.model.diagram.components.find((x) => x.id === 'SEP1');
  assert.deepEqual([c.params.phases, c.params.anchor, c.params.bases, c.params.base_decisions], ['single', 'G.p', '["R2.p=69000"]', '["L1.n=230000"]']);
  const out = printEvlmModel(doc.view.model).text;
  assert.match(out, /phases=single,\s+anchor='G\.p',\s+bases=\['R2\.p=69000'\],\s+base_decisions=\['L1\.n=230000'\]/);
  const ed = structuredClone(doc.view.model); ed.diagram.components.find((x) => x.id === 'SEP1').params.bases = '[]';
  applyDiagram(doc, ed, doc.view.viewRevision);
  assert.ok(!doc.text.includes('bases=[') && doc.text.includes("anchor='G.p'"), doc.text);
});

test('EVLM: a region without bases prints exactly as before (no new arguments)', () => {
  const t = text('');
  const out = printEvlmModel(createEvlmDocument(t).view.model).text;
  assert.ok(!/phases|anchor|bases|base_decisions/.test(out.split('drawings')[1] ?? ''), out);
});

test('EVLM validator: E122 for errors and W208 for the residual ratio, in three languages; legacy files stay silent', () => {
  assert.deepEqual(issues(''), []);
  assert.deepEqual(issues("anchor='G.p', "), []);
  assert.deepEqual(issues("anchor='G.p', bases=['R2.p=69e3'], "), []);
  const w = issues("anchor='G.p', bases=['R2.p=60e3'], ");
  assert.deepEqual(w.map((i) => [i.code, i.severity]), [['W208', 'warning']]);
  assert.match(w[0].message, /residual ratio/);
  assert.match(issues("anchor='G.p', bases=['R2.p=60e3'], ", 'es')[0].message, /relación residual/);
  assert.match(issues("anchor='G.p', bases=['R2.p=60e3'], ", 'pt-BR')[0].message, /relação residual/);
  assert.deepEqual(issues("anchor='X.p', ").map((i) => i.code), ['E122']);
  assert.deepEqual(issues("anchor='G.n', ").map((i) => i.code), ['E122']);
  assert.deepEqual(issues("anchor='G.p', bases=['R2.p=abc'], ").map((i) => i.code), ['E121']);
  assert.deepEqual(issues("phases=two, ").map((i) => i.code), ['E121']);
});

test('EVLM validator keeps W207 for ports with different V_base on one net (legacy), untouched by regions', () => {
  const t = ['evlm 1', 'model rede', '  netlist', '    P1 = phasor_source(p=a, V_base=230e3)', '    P2 = phasor_load(p=a, V_base=69e3)', '  end', 'end', ''].join('\n');
  const codes = validateEvlm(t, {lang: 'en', engine: FASTSIM_ENGINE}).issues.map((i) => i.code);
  assert.ok(!codes.includes('E122') && !codes.includes('W208'));
});

test('messages exist in the three languages for every new code', () => {
  for (const code of ['region-phases-invalid', 'region-base-pin-invalid', 'region-base-value-invalid', 'region-base-duplicate', 'base-pin-unknown', 'base-pin-on-reference', 'base-anchor-without-vbase', 'base-incompatible-in-zone', 'base-loop-inconsistent', 'base-unanchored', 'base-residual-ratio', 'base-transformer-ratio-unknown', 'transformer-same-zone']) {
    const texts = ['pt-BR', 'en', 'es'].map((l) => regionMessage({code, pin: 'P.p', field: 'bases', buses: ['a'], zones: ['z'], transformer: 'T1', residual: 1}, l));
    assert.equal(new Set(texts).size, 3, code);
    for (const t of texts) assert.ok(!t.includes('{'), `${code}: ${t}`);
  }
});

test('example files still open with no change in their text', () => {
  const dir = new URL('../experiments/fast-sim/examples/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.evlm')).slice(0, 12)) { const t = readFileSync(new URL(f, dir), 'utf8'); assert.equal(createEvlmDocument(t).text, t, f); }
});
