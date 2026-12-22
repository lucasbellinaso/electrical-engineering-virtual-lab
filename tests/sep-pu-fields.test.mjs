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
  assert.throws(() => resolvePuFields({components: [{id: 'V1', type: 'vdc', params: {V: '0.5pu'}, ports: {p: 'a', n: 'g'}}]}, [reg]), /só vale para R do resistor/);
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
  assert.ok(out.some((i) => i.code === 'E122' && /only applies to R of the resistor/.test(i.message)), JSON.stringify(out.map((i) => i.message)));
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
