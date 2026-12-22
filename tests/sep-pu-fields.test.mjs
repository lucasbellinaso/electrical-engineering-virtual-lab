// Etapa B5: valores em pu ou % escritos direto no campo de R, L e C (membros de uma Região SEP com base).
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {runEvlm} from '../assets/js/evlm/run.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {makeLoader} from './helpers/harness.mjs';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {FASTSIM_ENGINE} from '../assets/js/evlm/fastsim-engine.js';
import {parsePuField, puFieldsOf, resolvePuFields, siText} from '../assets/js/editor/region-pu-fields.js';

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const text = ({r = '0.05pu', l = '8%', c = '2pu', members = "['G', 'L1', 'R2', 'LL', 'CC']", anchor = "anchor='G.p', "} = {}) => ['evlm 1', 'model rede', '  netlist',
  '    G = vdc(p=a, n=gnd, V=1)', `    L1 = resistor(p=a, n=b, R='${r}')`, '    R2 = resistor(p=b, n=gnd, R=1)', `    LL = inductor(p=b, n=d, L='${l}')`, `    CC = capacitor(p=d, n=gnd, C='${c}')`, '  end', '  drawings',
  `    SEP1 = sep_region(members=${members}, V_base=230e3, S_base=100e6, ${anchor}x=0, y=0)`, '  end', 'end', ''].join('\n');
const net = (args) => { const model = createEvlmDocument(text(args)).view.model; return toNetlist(model, createRegistry([fastsimDomain]), {resolvePu: true}); };
const param = (nl, id, k) => nl.components.find((c) => c.id === id).params[k];

test('grammar: only positive numbers with pu or %', () => {
  assert.deepEqual(parsePuField('0.05pu'), {value: 0.05, unit: 'pu'});
  assert.deepEqual(parsePuField(' 8 % '), {value: 8, unit: '%'});
  assert.deepEqual(parsePuField('1e-2PU'), {value: 0.01, unit: 'pu'});
  for (const t of ['0pu', '-1pu', 'pu', '5', '5 kV', '2*0.05pu', '0.05 pu extra', '', undefined]) assert.equal(parsePuField(t), null, String(t));
  assert.equal(siText(26.450000000000003), '26.45');
});

test('R, L and C in pu become SI with the base of the zone (230 kV, 100 MVA, 60 Hz)', () => {
  const nl = net(), Zb = 230e3 ** 2 / 100e6;
  near(Number(param(nl, 'L1', 'R')), 0.05 * Zb, 1e-9);                         // 26.45 ohm
  near(Number(param(nl, 'LL', 'L')), 0.08 * Zb / (2 * Math.PI * 60), 1e-9);    // 8 % -> 0.08 pu
  near(Number(param(nl, 'CC', 'C')), 1 / (2 * Math.PI * 60 * 2 * Zb), 1e-9);
  assert.equal(param(nl, 'R2', 'R'), '1', 'a plain value is untouched');
});

test('plain models are untouched and the field keeps no unit in the netlist', () => {
  const nl = net({r: '12', l: '1e-3', c: '1e-6'});
  assert.equal(param(nl, 'L1', 'R'), '12'); assert.equal(param(nl, 'LL', 'L'), '1e-3');
  assert.ok(!JSON.stringify(nl).match(/\d\s*(pu|%)/));
});

test('errors say why: outside a region, without base, unsupported parameter', () => {
  assert.throws(() => net({members: "['G', 'R2', 'LL', 'CC']"}), /L1: .*precisa de uma Região SEP/);
  assert.throws(() => net({anchor: ''}), /precisa da base da zona de L1 na região SEP1/);
  const reg = {id: 'S', members: ['V1'], Sbase: 1e6, fNom: 60};
  assert.throws(() => resolvePuFields({components: [{id: 'V1', type: 'vdc', params: {V: '0.5pu'}, ports: {p: 'a', n: 'g'}}]}, [reg]), /só vale para R, L e C/);
});

test('puFieldsOf finds only fields written in pu', () => {
  const f = puFieldsOf([{id: 'A', type: 'resistor', params: {R: '0.1pu', note: 'x'}}, {id: 'B', type: 'resistor', params: {R: '5'}}]);
  assert.deepEqual(f.map((x) => [x.id, x.param, x.value, x.unit]), [['A', 'R', 0.1, 'pu']]);
});

const issues = (args, lang = 'en') => validateEvlm(text(args), {lang, engine: FASTSIM_ENGINE}).issues;

test('EVLM validator: pu fields are silent inside a region with a base; errors say why, in three languages', () => {
  assert.deepEqual(issues({}), []);
  const out = issues({members: "['G', 'R2', 'LL', 'CC']", l: '1e-3', c: '1e-6'});
  assert.ok(out.length >= 1 && out.every((i) => i.code === 'E122'), 'outside a region: errors only');
  assert.ok(out.some((i) => /L1\.R: .*needs a SEP region with a base/.test(i.message)), JSON.stringify(out.map((i) => i.message)));
  assert.ok(issues({members: "['G', 'R2', 'LL', 'CC']", l: '1e-3', c: '1e-6'}, 'pt-BR').some((i) => /precisa de uma Região SEP/.test(i.message)));
  assert.ok(issues({members: "['G', 'R2', 'LL', 'CC']", l: '1e-3', c: '1e-6'}, 'es').some((i) => /necesita una Región SEP/.test(i.message)));
  const nb = issues({anchor: '', l: '1e-3', c: '1e-6'});
  assert.ok(nb.length >= 1 && nb.every((i) => i.code === 'E122'), JSON.stringify(nb.map((i) => i.code)));
  assert.ok(nb.some((i) => /needs the base of L1's zone in region SEP1/.test(i.message)));
  const plain = validateEvlm(text({r: '12', l: '1e-3', c: '1e-6', anchor: ''}), {lang: 'en', engine: FASTSIM_ENGINE}).issues;
  assert.deepEqual(plain, [], 'plain values need nothing');
});

test('unsupported parameter: a pu value on a voltage source is an error', () => {
  const t = text({}).replace("V=1)", "V='0.5pu')");
  const out = validateEvlm(t, {lang: 'en', engine: FASTSIM_ENGINE}).issues;
  assert.ok(out.some((i) => i.code === 'E122' && /only applies to R, L and C/.test(i.message)), JSON.stringify(out.map((i) => i.message)));
});

test('EVLM round trip: the text keeps the value as written in pu (the netlist conversion never leaks into the text)', () => {
  const t = text({}), back = printEvlmModel(createEvlmDocument(t).view.model).text;
  assert.match(back, /R='0\.05pu'/); assert.match(back, /L='8%'/); assert.match(back, /C='2pu'/);
  assert.ok(!/26\.45/.test(back));
});

import {compileEvlm} from '../assets/js/evlm/compile-fastsim.js';
test('headless text run: the compiled model keeps the text and carries the regions; running it gives SI; outside a region it is an error', () => {
  const ok = compileEvlm(text({}), {engine: FASTSIM_ENGINE}), run = toNetlist(ok.model, createRegistry([fastsimDomain]), {resolvePu: true}), byId = (id) => run.components.find((c) => c.id === id);
  assert.equal(ok.model.netlist.components.find((c) => c.id === 'L1').params.R, '0.05pu', 'the compiled model keeps what was written');
  assert.equal(ok.problems.engine.length, 0, JSON.stringify(ok.problems.engine));
  near(Number(byId('L1').params.R), 0.05 * 230e3 ** 2 / 100e6); near(Number(byId('LL').params.L), 0.08 * (230e3 ** 2 / 100e6) / (2 * Math.PI * 60));
  const bad = compileEvlm(text({members: "['G', 'R2', 'LL', 'CC']", l: '1e-3', c: '1e-6'}), {engine: FASTSIM_ENGINE});
  assert.throws(() => toNetlist(bad.model, createRegistry([fastsimDomain]), {resolvePu: true}), /L1: .*precisa de uma Região SEP/);
});

const dir = mkdtempSync(join(tmpdir(), 'sep-pu-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const series = (r, regionArgs) => ['evlm 1', 'model t', 'netlist', 'G = ground(p=gnd)', 'V1 = vdc(p=a, n=gnd, V=230e3)', `L1 = resistor(p=a, n=b, R='${r}')`, 'R2 = resistor(p=b, n=c, R=26.45)', 'AM = ammeter(p=c, n=gnd, i=ia)', 'end',
  'drawings', `SEP1 = sep_region(members=['V1', 'AM', 'L1', 'R2'], V_base=230e3, S_base=100e6, ${regionArgs}x=0, y=0)`, 'end', 'simulation = transient(tStop=1e-3, dt=1e-5)', 'end', ''].join('\n');
const current = async (text) => { const r = await runEvlm(text, {run: (m, p) => runModel(m, p, {loader}), lang: 'pt-BR', path: 't.evlm'}); assert.ok(r.ok, JSON.stringify(r.problems)); return Array.from(r.signals.AM).at(-1); };

test('end to end: 0.05 pu on 230 kV / 100 MVA is 26.45 ohm in the run (I = 230 kV / 52.9 ohm); % and pu agree', async () => {
  const expected = 230e3 / (26.45 + 26.45);
  near(await current(series('0.05pu', "anchor='V1.p', ")), expected, 1e-6);
  near(await current(series('5%', "anchor='V1.p', ")), expected, 1e-6);
  near(await current(series('26.45', "anchor='V1.p', ")), expected, 1e-6);
});

test('end to end: a pu value outside a region or without a base stops the run with the reason', async () => {
  const go = (t) => runEvlm(t, {run: (m, p) => runModel(m, p, {loader}), lang: 'pt-BR', path: 't.evlm'});
  await assert.rejects(go(series('0.05pu', "anchor='V1.p', ").replace("members=['V1', 'AM', 'L1', 'R2']", "members=['V1', 'AM', 'R2']")), /L1: .*precisa de uma Região SEP/);
  await assert.rejects(go(series('0.05pu', '')), /precisa da base da zona de L1/);
});

// ---- edição: a regra vale quando o valor é digitado (comandos do editor), não só na conversão ----
import {createDocument, fromJSON} from '../assets/js/editor/document.js';
import {fastsimDomain as guardedDomain} from '../assets/js/editor/domains/fastsim.js?v=1.1.183';   // the same module copy the page (and pu-guard.js) uses
import {createCommandStack} from '../assets/js/editor/commands.js';
import {puBaseProblem} from '../assets/js/fastsim/pu-guard.js';
import {puIssues, regionsOf} from '../assets/js/editor/region-pu-fields.js';

const editor = (args = {}) => { const reg = createRegistry([guardedDomain]), model = createEvlmDocument(text({r: '1', l: '1e-3', c: '1e-6', ...args})).view.model, doc = createDocument({domain: 'fastsim', registry: reg, state: fromJSON(JSON.parse(JSON.stringify(model.diagram)), reg).state}); return {reg, doc, stack: createCommandStack(doc)}; };

test('typing: a pu value is accepted for a member with a base and refused outside a region or without a base', () => {
  const {doc, stack} = editor();
  stack.setParam('L1', 'R', '0.05pu');
  assert.equal(doc.getComponent('L1').params.R, '0.05pu', 'inside the region');
  stack.setParam('LL', 'L', '8%'); stack.setParam('CC', 'C', '2 pu');
  stack.setParam('L1', 'R', '12');                                   // plain units and expressions are always fine
  stack.setParam('L1', 'R', '2*13');
  const out = editor({members: "['G', 'R2', 'LL', 'CC']"});
  assert.throws(() => out.stack.setParam('L1', 'R', '0.05pu'), /precisa de uma Região SEP/);
  assert.equal(out.doc.getComponent('L1').params.R, '1', 'the value was not stored');
  assert.doesNotThrow(() => out.stack.setParam('L1', 'R', '12'), 'physical values stay free outside the region');
  const nb = editor({anchor: ''});
  assert.throws(() => nb.stack.setParam('L1', 'R', '0.05pu'), /precisa da base da zona de L1/);
});

test('typing: other parameters and types never take pu (no reinterpretation as SI)', () => {
  const {doc, stack} = editor();
  stack.setParam('G', 'V', '0.5pu');                                  // a source: plain text expression, the validator and the run refuse it, the editor does not guess
  assert.equal(doc.getComponent('G').params.V, '0.5pu');
});

test('moving a member out of the region or deleting it flags the pu value at once and stops the run', () => {
  const {reg, doc, stack} = editor({r: '0.05pu'});
  const issues = () => { const model = {diagram: doc.toJSON()}; const nl = toNetlist(model, reg); return puIssues(nl, regionsOf(doc.state.components), {lang: 'pt-BR'}); };
  assert.deepEqual(issues(), []);
  stack.setParam('SEP1', 'members', JSON.stringify(['G', 'R2', 'LL', 'CC']));   // L1 leaves the region
  const out = issues();
  assert.equal(out.length >= 1 && out[0].component, 'L1'); assert.match(out[0].text, /precisa de uma Região SEP/);
  assert.throws(() => toNetlist({diagram: doc.toJSON()}, reg, {resolvePu: true}), /L1: .*precisa de uma Região SEP/, 'the run stops; the text is never read as SI');
  stack.undo();
  assert.deepEqual(issues(), []);
  stack.removeComponent(['SEP1']);                                    // the region is deleted
  assert.equal(issues()[0]?.code, 'pu-field-no-region');
  assert.throws(() => toNetlist({diagram: doc.toJSON()}, reg, {resolvePu: true}), /precisa de uma Região SEP/);
});

import {applyDiagram} from '../assets/js/evlm/fastsim-sync.js';
test('diagram to text: a value typed in pu is written quoted, so Simulate does not refuse it as a bad expression', () => {
  const doc = createEvlmDocument(text({r: '1', l: '1e-3', c: '1e-6'})), m = structuredClone(doc.view.model);
  m.diagram.components.find((c) => c.id === 'L1').params.R = '0.05pu';
  m.diagram.components.find((c) => c.id === 'LL').params.L = '8%';
  applyDiagram(doc, m, doc.viewRevision);
  assert.match(doc.text, /L1 = resistor\(p=a, n=b, R='0\.05pu'\)/); assert.match(doc.text, /L='8%'/);
  assert.deepEqual(validateEvlm(doc.text, {lang: 'en', engine: FASTSIM_ENGINE}).issues, []);
});

// ---- bancos trifásicos (resistor3ph, inductor3ph, capacitor3ph) ----
import {capacitanceFromQ, inductanceFromQ, resistanceFromP} from '../assets/js/editor/shunt-equivalents.js';
const bank = ({type = 'capacitor3ph', key = 'C', value = '2pu', connection = 'Y', role = 'shunt', input = 'element', extra = ''} = {}) => ['evlm 1', 'model rede', '  netlist',
  '    G = vdc(p=a, n=gnd, V=1)', '    T1 = resistor(p=a, n=b, R=1)', `    BK = ${type}(a=b, b=b, c=b${role === 'series' ? ', a2=d, b2=d, c2=d' : ''}, role=${role}, connection=${connection}, input=${input}, ${key}='${value}'${extra})`, `    R2 = resistor(p=${role === 'series' ? 'd' : 'b'}, n=gnd, R=1)`, '  end', '  drawings',
  "    SEP1 = sep_region(members=['G', 'T1', 'BK', 'R2'], V_base=230e3, S_base=100e6, anchor='G.p', x=0, y=0)", '  end', 'end', ''].join('\n');
const bankNet = (o) => toNetlist(createEvlmDocument(bank(o)).view.model, createRegistry([fastsimDomain]), {resolvePu: true}).components.find((c) => c.id === 'BK');
test('three-phase banks: element value in pu uses Zb per phase; a delta element is 3 Zb (C: one third)', () => {
  const Zb = 230e3 ** 2 / 100e6, w = 2 * Math.PI * 60;
  near(Number(bankNet({type: 'resistor3ph', key: 'R', value: '0.05pu', connection: 'Y'}).params.R), 0.05 * Zb);
  near(Number(bankNet({type: 'resistor3ph', key: 'R', value: '0.05pu', connection: 'D'}).params.R), 3 * 0.05 * Zb);
  near(Number(bankNet({type: 'inductor3ph', key: 'L', value: '8%', connection: 'D'}).params.L), 3 * 0.08 * Zb / w);
  near(Number(bankNet({type: 'capacitor3ph', key: 'C', value: '2pu', connection: 'Y'}).params.C), 1 / (w * 2 * Zb));
  near(Number(bankNet({type: 'capacitor3ph', key: 'C', value: '2pu', connection: 'D'}).params.C), 1 / (w * 2 * Zb * 3));
  near(Number(bankNet({type: 'capacitor3ph', key: 'C', value: '2pu', connection: 'Yg'}).params.C), 1 / (w * 2 * Zb), 1e-9);
});

test('three-phase banks: agrees with the independent Qn / Pn conversions of shunt-equivalents (pu = Sb / Qn)', () => {
  const Sb = 100e6, VL = 230e3, fn = 60;
  for (const connection of ['Y', 'Yg', 'D']) {
    const Qn = 25e6, z = Sb / Qn;   // b_pu = Qn / Sb, so the reactance in pu is Sb / Qn
    near(Number(bankNet({type: 'capacitor3ph', key: 'C', value: `${z}pu`, connection}).params.C), capacitanceFromQ({VL, Qn, fn, connection, Rs: 0}), 1e-9);
    near(Number(bankNet({type: 'inductor3ph', key: 'L', value: `${z}pu`, connection}).params.L), inductanceFromQ({VL, Qn, fn, connection}), 1e-9);
    const Pn = 10e6;
    near(Number(bankNet({type: 'resistor3ph', key: 'R', value: `${Sb / Pn}pu`, connection}).params.R), resistanceFromP({VL, Pn, connection}), 1e-9);
  }
});

test('three-phase banks: a series bank ties the zone across it; power input and non-element parameters refuse pu', () => {
  near(Number(bankNet({type: 'resistor3ph', key: 'R', value: '0.05pu', role: 'series'}).params.R), 0.05 * 230e3 ** 2 / 100e6);
  assert.throws(() => bankNet({input: 'power', value: '0.05pu'}), /só vale para R, L e C/);
  assert.deepEqual(issues({}), []);
  const out = validateEvlm(bank({input: 'power'}), {lang: 'en', engine: FASTSIM_ENGINE}).issues;
  assert.ok(out.some((i) => i.code === 'E122' && /only applies to R, L and C/.test(i.message)), JSON.stringify(out.map((i) => i.message)));
  assert.deepEqual(validateEvlm(bank({}), {lang: 'en', engine: FASTSIM_ENGINE}).issues, [], 'a valid bank in pu is silent');
});

test('three-phase banks: typing pu outside a region is refused like the two-terminal types', () => {
  const reg = createRegistry([guardedDomain]), model = createEvlmDocument(bank({value: '1', members: undefined})).view.model.diagram;
  const doc = createDocument({domain: 'fastsim', registry: reg, state: fromJSON(JSON.parse(JSON.stringify(model)), reg).state}), stack = createCommandStack(doc);
  stack.setParam('BK', 'C', '2pu');
  assert.equal(doc.getComponent('BK').params.C, '2pu');
  stack.setParam('SEP1', 'members', JSON.stringify(['G', 'T1', 'R2']));
  assert.throws(() => stack.setParam('BK', 'C', '3pu'), /precisa de uma Região SEP/);
});
