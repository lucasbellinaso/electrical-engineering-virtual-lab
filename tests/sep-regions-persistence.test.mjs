// Etapa A2: a Região SEP no documento do editor (JSON), no EVLM (texto, IR, validador, sincronização) e nos arquivos existentes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createRegistry, createDocument, fromJSON} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {isDrawingType} from '../assets/js/editor/drawing.js';
import {regionFromComponent, componentFromRegion, regionsOfState, regionParamDefaults} from '../assets/js/editor/region-component.js';
import {normalizeRegion, validateRegionSet, SEP_REGION_TYPE} from '../assets/js/editor/regions.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {applyDiagram} from '../assets/js/evlm/fastsim-sync.js';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';

const reg = createRegistry([fastsimDomain]);
const fresh = () => { const doc = createDocument({domain: 'fastsim', registry: reg}); return {doc, st: createCommandStack(doc)}; };
const region = (id, x, y, o = {}) => normalizeRegion({id, rect: {x, y, w: 400, h: 300}, ...o}).region;

test('the region is a component without ports that the engines treat as a canvas graphic', () => {
  assert.equal(isDrawingType(SEP_REGION_TYPE), true);
  const d = reg.getType(SEP_REGION_TYPE);
  assert.deepEqual([d.ports.length, d.region, d.hiddenByDefault], [0, true, true]);
  assert.ok(!reg.typeNames({includeHidden: false}).includes(SEP_REGION_TYPE));
});
test('JSON round trip keeps region, members and settings; conversions are inverse', () => {
  const {doc, st} = fresh();
  const r1 = st.addComponent({type: 'resistor', position: {x: 100, y: 100}});
  const r = region('SEP1', 40, 60, {label: 'x', name: 'Rede A', mode: 'steady', representation: 'positive', analysis: 'power-flow', fNom: 50, Sbase: 50e6, Vbase: 13.8e3, members: [r1], extra: {emt: {representation: 'abc'}}, showFlow: {enabled: true, buses: false, branches: true}});
  const c = componentFromRegion(r);
  const id = st.addComponent({id: 'SEP1', ...c});
  assert.equal(id, 'SEP1');
  const again = fromJSON(JSON.parse(JSON.stringify(doc.toJSON())), reg);
  const back = regionFromComponent(again.state.components.find((x) => x.id === 'SEP1'));
  assert.deepEqual(back.diagnostics, []);
  assert.deepEqual(back.region, r);
  assert.deepEqual(regionsOfState(again.state).regions.map((x) => x.id), ['SEP1']);
});
test('two regions with their own frequency and base power; undo and redo of move, resize, members and settings', () => {
  const {doc, st} = fresh();
  const a = st.addComponent({id: 'SEP1', ...componentFromRegion(region('SEP1', 0, 0, {fNom: 50, Sbase: 50e6}))});
  st.addComponent({id: 'SEP2', ...componentFromRegion(region('SEP2', 600, 0))});
  const get = (id) => regionFromComponent(doc.getComponent(id)).region;
  assert.deepEqual([get('SEP1').fNom, get('SEP2').fNom, get('SEP1').Sbase, get('SEP2').Sbase], [50, 60, 50e6, 100e6]);
  const rid = st.addComponent({type: 'resistor', position: {x: 50, y: 50}});
  const before = doc.state;
  st.setParam(a, 'members', JSON.stringify([rid])); st.setParam(a, 'width', 800); st.setParam(a, 'mode', 'rms'); st.setParam(a, 'analysis', 'rms-dynamics'); st.setParam(a, 'representation', 'positive');
  assert.deepEqual([get('SEP1').members, get('SEP1').rect.w, get('SEP1').mode], [[rid], 800, 'rms']);
  st.setParam(a, 'representation', 'positive');   // same value: no history entry
  for (let i = 0; i < 6 && doc.state !== before; i++) st.undo();   // the mode derives its representation and analysis in the same entry
  assert.equal(doc.state, before);
  st.redo(); assert.deepEqual(get('SEP1').members, [rid]);
});
test('invalid parameter values are refused by the document', () => {
  const {st} = fresh();
  const id = st.addComponent({id: 'SEP1', ...componentFromRegion(region('SEP1', 0, 0))});
  assert.throws(() => st.setParam(id, 'members', 'not json'), /param|inv/i);
  assert.throws(() => st.setParam(id, 'mode', 'dc'));
  assert.throws(() => st.setParam(id, 'width', 10));
});
test('regions never reach the netlist or the engines', () => {
  const {doc, st} = fresh();
  st.addComponent({type: 'resistor', position: {x: 0, y: 0}});
  const base = toNetlist({diagram: doc.toJSON()}, reg).components.length;
  st.addComponent({id: 'SEP1', ...componentFromRegion(region('SEP1', 0, 0))});
  assert.equal(toNetlist({diagram: doc.toJSON()}, reg).components.length, base);
});

const BASE = ['evlm 1', 'model rede', '  netlist', '    R1 = resistor(p=a, n=gnd, R=1)', '    V1 = vdc(p=a, n=gnd, V=1)', '  end'];
const withRegions = (...lines) => [...BASE, '  drawings', ...lines.map((l) => '    ' + l), '  end', 'end', ''].join('\n');
const LINE = "SEP1 = sep_region(label='Rede A', width=500, height=300, f_nom=50, members=['R1', 'V1'], x=40, y=60)";

test('EVLM: the region is read into the IR and the view, and saved back byte for byte', () => {
  const text = withRegions(LINE);
  const doc = createEvlmDocument(text);
  assert.equal(doc.text, text);
  assert.deepEqual(doc.view.problems, {syntax: [], validation: [], engine: []});
  const ir = doc.view.ir.models ? Object.values(doc.view.ir.models)[0] ?? doc.view.ir : doc.view.ir;
  const d = (ir.drawings ?? doc.view.ir.drawings ?? []).find((x) => x.name === 'SEP1');
  assert.ok(d && d.type === 'sep_region' && d.f_nom === 50 && d.members.join() === 'R1,V1');
  const c = doc.view.model.diagram.components.find((x) => x.id === 'SEP1');
  const {region: r, diagnostics} = regionFromComponent(c);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual([r.name, r.rect, r.fNom, r.members], ['Rede A', {x: 40, y: 60, w: 500, h: 300}, 50, ['R1', 'V1']]);
});
test('EVLM: printing the model and editing the region in the diagram rewrite only its line', () => {
  const doc = createEvlmDocument(withRegions(LINE));
  assert.match(printEvlmModel(doc.view.model).text, /SEP1 = sep_region\(label='Rede A', width=500, height=300, f_nom=50, members=\['R1', 'V1'\], x=40, y=60\)/);
  const ed = structuredClone(doc.view.model), c = ed.diagram.components.find((x) => x.id === 'SEP1');
  c.position = {x: 100, y: 60}; c.params.members = JSON.stringify(['R1']); c.params.mode = 'rms'; c.params.analysis = 'rms-dynamics';
  applyDiagram(doc, ed, doc.view.viewRevision);
  assert.ok(doc.text.includes("SEP1 = sep_region(label='Rede A', width=500, height=300, mode=rms, f_nom=50, members=['R1'], x=100, y=60)"), doc.text);   // the analysis is the mode's default: not written
  assert.ok(doc.text.startsWith(BASE.join('\n')));
});
test('EVLM: a new region drawn in the editor is added to the drawings section', () => {
  const doc = createEvlmDocument(BASE.concat(['end', '']).join('\n'));
  const ed = structuredClone(doc.view.model);
  ed.diagram.components.push({id: 'SEP1', type: SEP_REGION_TYPE, domainId: 'fastsim', rotation: 0, mirror: false, ...componentFromRegion(region('SEP1', 10, 20, {members: ['R1']}))});
  applyDiagram(doc, ed, doc.view.viewRevision);
  assert.match(doc.text, /drawings\n\s+SEP1 = sep_region\(.*members=\['R1'\], x=10, y=20\)\n\s+end/);
  assert.ok(createEvlmDocument(doc.text).view.model.diagram.components.some((x) => x.id === 'SEP1'));
});
test('EVLM validator: settings, unknown members, double membership and nesting have code E121 or E106', () => {
  const codes = (...l) => validateEvlm(withRegions(...l), {lang: 'en', engine: FASTSIM_ENGINE}).issues.map((i) => i.code);
  assert.deepEqual(codes(LINE), []);
  assert.deepEqual(codes("SEP1 = sep_region(f_nom=0, x=0, y=0)"), ['E121']);
  assert.deepEqual(codes("SEP1 = sep_region(members=['R9'], x=0, y=0)"), ['E106']);
  assert.deepEqual(codes("SEP1 = sep_region(mode=rms, representation=abc, x=0, y=0)"), ['E121']);
  assert.deepEqual(codes("SEP1 = sep_region(members=['R1'], x=0, y=0)", "SEP2 = sep_region(members=['R1'], x=900, y=0)"), ['E121']);
  assert.deepEqual(codes("SEP1 = sep_region(width=500, height=300, x=0, y=0)", "SEP2 = sep_region(width=200, height=100, x=50, y=50)"), ['E121']);
  assert.match(validateEvlm(withRegions("SEP1 = sep_region(f_nom=0, x=0, y=0)"), {lang: 'es', engine: FASTSIM_ENGINE}).issues[0].message, /frecuencia nominal/);
});
test('compatibility: files without regions keep their text, view and netlist; the legacy global system stays', () => {
  const plain = BASE.concat(['end', '']).join('\n');
  const doc = createEvlmDocument(plain);
  assert.equal(doc.text, plain);
  assert.equal(doc.view.model.diagram.components.some((c) => c.type === SEP_REGION_TYPE), false);
  assert.deepEqual(validateEvlm(plain, {lang: 'en'}).issues, []);
  // a region does not change the electrical model: same netlist with and without it
  const withR = createEvlmDocument(withRegions(LINE));
  const nets = (d) => JSON.stringify(toNetlist({...d.view.model}, reg).components.map((c) => [c.id, c.type, c.ports]));
  assert.equal(nets(withR), nets(doc));
  // example files still open with no region found and no change in their text
  const dir = new URL('../experiments/fast-sim/examples/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.evlm')).slice(0, 12);
  assert.ok(files.length > 0);
  for (const f of files) { const t = readFileSync(new URL(f, dir), 'utf8'); const d = createEvlmDocument(t); assert.equal(d.text, t, f); }
});

test('regression: representation and analysis omitted in the text follow the mode, and the editor agrees with the normalisation', () => {
  const expected = {steady: ['positive', 'power-flow'], emt: ['single', 'transient'], rms: ['positive', 'rms-dynamics']};
  for (const [mode, [rep, ana]] of Object.entries(expected)) {
    const text = withRegions(`SEP1 = sep_region(mode=${mode}, x=0, y=0)`);
    const doc = createEvlmDocument(text);
    const c = doc.view.model.diagram.components.find((x) => x.id === 'SEP1');
    assert.deepEqual([c.params.representation, c.params.analysis], [rep, ana], mode);
    const {region, diagnostics} = regionFromComponent(c);
    assert.deepEqual(diagnostics, [], mode);
    assert.deepEqual([region.representation, region.analysis], [rep, ana], mode);
    assert.deepEqual(validateEvlm(text, {lang: 'en', engine: FASTSIM_ENGINE}).issues, [], mode);
    assert.equal(doc.text, text, `${mode}: saved back unchanged`);
    assert.equal(printEvlmModel(doc.view.model).text.includes('representation='), false, `${mode}: mode defaults are not written`);
  }
  // an explicit non-default choice is written and read back
  const text = withRegions("SEP1 = sep_region(mode=emt, representation=abc, x=0, y=0)");
  const c = createEvlmDocument(text).view.model.diagram.components.find((x) => x.id === 'SEP1');
  assert.deepEqual([c.params.representation, c.params.analysis], ['abc', 'transient']);
  assert.equal(createEvlmDocument(text).text, text);
  // a region written by the editor for emt with the descriptor defaults would be inconsistent: its defaults come from the mode
  const emt = regionParamDefaults('emt');
  assert.deepEqual([emt.representation, emt.analysis], ['single', 'transient']);
  assert.deepEqual([regionParamDefaults('nope').mode, regionParamDefaults().analysis], ['steady', 'power-flow']);
});
