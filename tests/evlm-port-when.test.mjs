// Portas que dependem do tipo escolhido na instância (`electrical(when=...)`), nomes das opções (`labels`) e o que o editor grava quando o tipo muda.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {applyDiagram, diagramSteps} from '../assets/js/evlm/fastsim-sync.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {runEvlm} from '../assets/js/evlm/run.js';
import {validateEvlm} from '../assets/js/evlm/validate.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {createFastSimRegistry, portsLost} from '../assets/js/fastsim/submodel.js';
import {fromJSON} from '../assets/js/editor/document.js?v=1.1.183';
import {createCommandStack} from '../assets/js/editor/commands.js?v=1.1.183';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'when-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
// tipo a: 1 ohm entre p e n. tipo b: 1 ohm de p a o e 1 ohm de o a n, com a porta do meio.
const T = (line, labels = "labels={a: 'Direto', b: text(pt_BR='Com meio', en='With middle')}") => `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nAM = ammeter(p=a, n=e, i=ia)\n${line}\nR9 = resistor(p=m, n=gnd, R=1)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n
model v\nports\np = electrical()\nn = electrical()\no = electrical(when=tipo == 'b')\nend\nparameters\ntipo = param('a', choices=['a', 'b'], ${labels})\nend\nvariants tipo\ncase 'a'\nnetlist\nR1 = resistor(p=p, n=n, R=1)\nend\ncase 'b'\nnetlist\nR1 = resistor(p=p, n=o, R=1)\nR2 = resistor(p=o, n=n, R=1)\nend\nend\nend\nend\n`;
const WIRED = "X = v(p=e, n=gnd, tipo='b', o=m)";
const portsOf = (view, id = 'X') => { const r = createFastSimRegistry(view.model.submodels), c = view.model.diagram.components.find((x) => x.id === id); return r.getType(c.type).portsFor(c.params).map((p) => p.id); };
const current = async (text) => { const r = await runEvlm(text, {run: (m, p) => runModel(m, p, {loader}), lang: 'pt-BR'}); assert.ok(r.ok, JSON.stringify(r.problems)); return Array.from(r.signals.AM).at(-1); };
const near = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-9, `${label}: ${a} != ${b}`);
const lineOf = (doc, name) => doc.text.split('\n').find((l) => l.trim().startsWith(`${name} = `)).trim();
/** O mesmo texto com as posições e os fios escritos nele (os do desenho automático). */
function drawn(text) {
  const printed = printEvlmModel(createEvlmDocument(text).view.model).text, part = printed.slice(printed.indexOf('  layout\n'), printed.indexOf('\n  model v'));
  return text.replace('G = ground(p=gnd)', 'G = ground(p=gnd)\nGND1 = ground(p=gnd)\nGND2 = ground(p=gnd)').replace('dt=1e-5)\n', `dt=1e-5)\n${part}`);
}
/** O editor da página sobre um documento: muda o diagrama e grava. */
function editor(text) {
  const doc = createEvlmDocument(text), model = structuredClone(doc.view.model), reg = createFastSimRegistry(model.submodels), diagram = fromJSON(model.diagram, reg), stack = createCommandStack(diagram);
  return {doc, diagram, stack, reg, save: () => { model.diagram = diagram.toJSON(); return applyDiagram(doc, model, doc.viewRevision); }};
}

test('a porta só existe com o tipo que a usa, e as outras não saem do lugar', () => {
  assert.deepEqual(portsOf(createEvlmDocument(T(WIRED)).view), ['p', 'n', 'o']);
  const view = createEvlmDocument(T('X = v(p=e, n=gnd)')).view; assert.deepEqual(portsOf(view), ['p', 'n']);
  const t = createFastSimRegistry(view.model.submodels).getType('sub.v'), at = (v) => Object.fromEntries(t.portsFor({tipo: v}).map((p) => [p.id, p.offset]));
  assert.deepEqual(at("'a'"), {p: at("'b'").p, n: at("'b'").n});
  assert.equal(t.portsFor({tipo: 'depende_do_init'}).length, 3, 'sem saber o valor, a porta aparece');
});

test('a simulação usa o tipo e a porta: correntes calculadas à mão', async () => {
  near(await current(T('X = v(p=e, n=gnd)')), 10, 'tipo a'); near(await current(T(WIRED)), 10 / 1.5, 'tipo b, com 1 ohm no meio');
});

test('ligar uma porta que a instância não tem é aviso, e a ligação fica fora', async () => {
  const text = T('X = v(p=e, n=gnd, o=m)'), w = validateEvlm(text, {lang: 'pt-BR'}).issues.filter((i) => i.kind === 'portOff');
  assert.equal(w.length, 1); assert.equal(w[0].code, 'W213'); assert.equal(w[0].severity, 'warning'); assert.match(w[0].message, /X não tem a porta o .*when=tipo == 'b'/);
  assert.equal(validateEvlm(T(WIRED)).issues.filter((i) => i.kind === 'portOff').length, 0);
  assert.deepEqual(diagramSteps(createEvlmDocument(text).view, structuredClone(createEvlmDocument(text).view.model)).steps, [], 'abrir e salvar não muda o texto');
  near(await current(text), 10, 'tipo a');
});

test('os nomes das opções: um texto ou um por idioma; o valor gravado não muda; um nome de opção que não existe é erro', () => {
  const view = createEvlmDocument(T(WIRED)).view, p = createFastSimRegistry(view.model.submodels).getType('sub.v').params.tipo;
  assert.deepEqual({...p.optionLabels}, {"'a'": 'Direto', "'b'": {'pt-BR': 'Com meio', en: 'With middle'}}); assert.deepEqual([...p.options], ["'a'", "'b'"]);
  assert.match(printEvlmModel(view.model).text, /o = electrical\(when=tipo == 'b'\)[\s\S]*labels=\{a: 'Direto', b: text\(pt_BR='Com meio', en='With middle'\)\}/);
  const bad = validateEvlm(T(WIRED, "labels={c: 'Outro'}")).issues.filter((i) => i.severity === 'error'); assert.equal(bad.length, 1); assert.match(bad[0].message, /c .*a, b/);
});

for (const stored of [false, true]) test(`trocar o tipo no editor grava a linha certa, na ida e na volta (${stored ? 'fios no texto' : 'fios automáticos'})`, async () => {
  const e = editor(stored ? drawn(T(WIRED)) : T(WIRED)), wires = () => e.diagram.state.wires.length, all = wires();
  const before = e.diagram.state; e.stack.setParam('X', 'tipo', "'a'"); assert.deepEqual(portsLost(before, e.diagram.state, e.reg), ['X.o'], 'o aviso diz qual ligação saiu'); assert.deepEqual(portsLost(before, before, e.reg), []); e.save();
  assert.equal(lineOf(e.doc, 'X').replace(/\s/g, ''), "X=v(p=e,n=gnd,tipo='a')"); assert.equal(wires(), all - 1, 'só o fio da porta que saiu');
  near(await current(e.doc.text), 10, 'tipo a');
  e.stack.undo(); assert.equal(wires(), all, 'desfazer num passo traz o fio de volta'); e.save();
  assert.match(lineOf(e.doc, 'X'), /tipo='b'.*o=\w+\)$/); near(await current(e.doc.text), 10 / 1.5, 'tipo b');
});
