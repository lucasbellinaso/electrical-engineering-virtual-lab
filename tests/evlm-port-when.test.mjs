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
  const printed = printEvlmModel(createEvlmDocument(text).view.model).text, part = printed.slice(printed.indexOf('  layout\n'), printed.search(/\n  model \w/));
  const grounds = [...new Set(part.match(/\bGND\d+\b/g))].map((g) => `\n${g} = ground(p=gnd)`).join('');
  return text.replace('G = ground(p=gnd)', `G = ground(p=gnd)${grounds}`).replace('dt=1e-5)\n', `dt=1e-5)\n${part}`);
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

// O nó do meio existe em todos os casos: 1 ohm de p a m e 1 ohm de m a n. A porta o é o nó m, e fora dela há 1 ohm de ext a gnd.
const MID = (when, params) => `model w\nports\np = electrical()\nn = electrical()\no = electrical(net=m, when=${when})\nend\nparameters\n${params}\nend\nnetlist\nRa = resistor(p=p, n=m, R=1)\nRb = resistor(p=m, n=n, R=1)\nend\nend\n`;
const NET = (lines, subs) => `evlm 1\nmodel t\nparameters\nk = param(1)\nend\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nAM = ammeter(p=a, n=e, i=ia)\n${lines}\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n${subs}end\n`;
const LOAD = 'R9 = resistor(p=ext, n=gnd, R=1)', KIND = "tipo = param('a', choices=['a', 'b'])", ON = 10 / 1.5, OFF = 5;
test('a ligação de uma porta que a instância não tem não conduz, com ou sem variants', async () => {
  const kind = MID("tipo == 'b'", KIND), flag = MID('on', 'on = param(false)'), number = MID('on', 'on = param(0)');
  for (const [line, sub, i] of [['w(p=e, n=gnd, o=ext)', kind, OFF], ["w(p=e, n=gnd, o=ext, tipo='b')", kind, ON], ['w(p=e, n=gnd, o=ext)', flag, OFF], ['w(p=e, n=gnd, o=ext, on=true)', flag, ON],
    ['w(p=e, n=gnd, o=ext)', number, OFF], ['w(p=e, n=gnd, o=ext, on=2)', number, ON], ['w(p=e, n=gnd, o=ext, on=k)', number, ON], ['w(p=e, n=gnd, o=ext, on=k-1)', number, OFF]]) near(await current(NET(`X = ${line}\n${LOAD}`, sub)), i, line);
  // duas instâncias de condições opostas, em qualquer ordem
  const two = ['X = w(p=e, n=gnd, o=ext)', "Y = w(p=e, n=gnd, o=ext, tipo='b')"];
  for (const lines of [two, [...two].reverse()]) near(await current(NET(`${lines.join('\n')}\n${LOAD}`, kind)), OFF + ON, lines[0]);
});
test('padrão que depende de outro parâmetro ou de uma constante: a porta segue o valor que a instância dá, no motor e no editor', async () => {
  const cases = [['a = param(0)\non = param(a)', ''], ["a = param(0)\non = param(max(a - 2, 0))", ''], ['a = param(0)\nb = param(c - 1)\non = param(b)', 'constants\nc = const(a + 1)\nend\n']];
  for (const [params, constants] of cases) {
    const sub = MID('on', params).replace('netlist\n', `${constants}netlist\n`);
    for (const [args, on] of [['', false], [', a=3', true], [', on=1', true], [', a=3, on=0', false], [', a=k-1', false]]) {
      const text = NET(`X = w(p=e, n=gnd, o=ext${args})\n${LOAD}`, sub), label = `${params} ${args}`;
      near(await current(text), on ? ON : OFF, label); assert.equal(validateEvlm(text).issues.some((i) => i.kind === 'portOff'), !on, label);
      // no campo, um valor igual ao padrão guardado não se distingue do próprio padrão: só na dúvida o editor mostra a porta que a simulação não tem
      if (args === ', a=3, on=0') assert.ok(portsOf(createEvlmDocument(text).view).includes('o')); else if (!args.includes('k')) assert.equal(portsOf(createEvlmDocument(text).view).includes('o'), on, `editor: ${label}`);
    }
  }
  // o valor derivado é o mesmo na porta e nas peças: Rb = 1 + on
  const both = MID('on', 'a = param(0)\non = param(a)').replace('Rb = resistor(p=m, n=n, R=1)', 'Rb = resistor(p=m, n=n, R=1+on)');
  near(await current(NET(`X = w(p=e, n=gnd, a=1)\n${LOAD}`, both)), 10 / 3, 'peças'); near(await current(NET(`X = w(p=e, n=gnd)\n${LOAD}`, both)), 5, 'padrão'); near(await current(NET(`X = w(p=e, n=gnd, a=1, on=0)\n${LOAD}`, both)), 5, 'valor dado igual ao padrão');
  // e passado por fora
  const outer = `model fora\nports\np = electrical()\nn = electrical()\nend\nparameters\nq = param(0)\nliga = param(q)\nend\nnetlist\nX1 = w(p=p, n=n, o=ext, a=liga)\n${LOAD.replace('gnd', 'n')}\nend\nend\n${MID('on', 'a = param(0)\non = param(a)')}`;
  near(await current(NET('X = fora(p=e, n=gnd, q=1)', outer)), ON, 'q=1'); near(await current(NET('X = fora(p=e, n=gnd)', outer)), OFF, 'q=0');
  // um ciclo não trava: é o erro de sempre
  assert.ok(validateEvlm(NET('X = w(p=e, n=gnd, o=ext)', MID('on', 'a = param(on)\non = param(a)'))).issues);
});
test('na dúvida entre padrão derivado e valor dado, o editor não apaga fio nem argumento, e a simulação segue o texto', async () => {
  const sub = MID('on', 'a = param(1)\non = param(a)'), at = (args) => NET(`X = w(p=e, n=gnd, o=ext${args})\n${LOAD}`, sub);
  // on dado, igual ao padrão: a porta existe, no texto aberto e depois de mudar só o a
  const loaded = at(', a=0, on=1'); near(await current(loaded), ON, 'aberto'); assert.ok(portsOf(createEvlmDocument(loaded).view).includes('o')); assert.equal(validateEvlm(loaded).issues.some((i) => i.kind === 'portOff'), false);
  // [começo, corrente antes, corrente com a=0]: com on dado, nada muda; sem ele, a ligação deixa de conduzir, com aviso, e continua escrita
  for (const stored of [false, true]) for (const [args, first, then] of [[', a=1, on=1', ON, ON], ['', ON, OFF]]) {
    const e = editor(stored ? drawn(at(args)) : at(args)), wires = e.diagram.state.wires.length, label = `${args} ${stored}`;
    near(await current(e.doc.text), first, label);
    const before = e.diagram.state; e.stack.setParam('X', 'a', '0'); assert.deepEqual(portsLost(before, e.diagram.state, e.reg), [], label); assert.equal(e.diagram.state.wires.length, wires, label);
    e.save(); assert.match(lineOf(e.doc, 'X'), /o=ext/, label); assert.match(lineOf(e.doc, 'X'), /a=0/, label); near(await current(e.doc.text), then, label);
    assert.equal(validateEvlm(e.doc.text).issues.some((i) => i.kind === 'portOff'), then === OFF, label);
    const once = e.doc.text; e.save(); assert.equal(e.doc.text, once, `salvar de novo não muda: ${label}`);
    e.stack.undo(); e.save(); assert.match(lineOf(e.doc, 'X'), /o=ext/, label); near(await current(e.doc.text), first, `desfeito: ${label}`);
  }
  // um valor que só o modelo de cima conhece: a mesma regra
  const e = editor(at('')); e.stack.setParam('X', 'a', 'k-1'); e.save(); assert.match(lineOf(e.doc, 'X'), /o=ext.*a=k-1/); near(await current(e.doc.text), OFF, 'k-1');
});
test('a ligação inativa não conta na rede, e o editor e a simulação leem a condição do mesmo jeito', () => {
  const text = NET(`X = w(p=e, n=gnd, o=ext)\n${LOAD}`, MID('on', 'on = param(0)')), {issues} = validateEvlm(text), view = createEvlmDocument(text).view;
  assert.deepEqual(issues.map((i) => i.kind).filter((k) => ['portOff', 'singleTerminal'].includes(k)).sort(), ['portOff', 'singleTerminal'], 'ext fica com um só terminal');
  assert.deepEqual(portsOf(view), ['p', 'n']); assert.equal(view.ir.models.t.components.find((c) => c.name === 'X').pins.o, undefined); assert.equal(view.ir.models.w.ports.find((p) => p.name === 'o').active, false);
  assert.deepEqual(diagramSteps(view, structuredClone(view.model)).steps, []); assert.match(view.text, /o=ext/, 'o texto continua como escrito');
});
test('a escolha passada por um submodelo de fora chega à porta e ao tipo do de dentro', async () => {
  const outer = (param, pass) => `model fora\nports\np = electrical()\nn = electrical()\nend\nparameters\n${param}\nend\nconstants\nc = const(${pass})\nend\nnetlist\nX1 = w(p=p, n=n, o=ext, on=c)\n${LOAD.replace('gnd', 'n')}\nend\nend\n`;
  const inner = MID('on', 'on = param(0)');
  for (const [v, i] of [[0, OFF], [1, ON]]) near(await current(NET(`X = fora(p=e, n=gnd, liga=${v})`, outer('liga = param(0)', 'liga') + inner)), i, `liga=${v}`);
  near(await current(NET('X = fora(p=e, n=gnd)\nY = fora(p=e, n=gnd, liga=1)', outer('liga = param(0)', 'liga') + inner)), OFF + ON, 'as duas juntas');
  const typed = `model fora\nports\np = electrical()\nn = electrical()\nend\nparameters\nt = param('a', choices=['a', 'b'])\nend\nnetlist\nX1 = v(p=p, n=n, tipo=t)\nend\nend\n${T('').slice(T('').indexOf('model v'), T('').lastIndexOf('end\n'))}`;
  near(await current(NET("X = fora(p=e, n=gnd, t='b')", typed)), 5, 'o tipo b tem 2 ohm'); near(await current(NET('X = fora(p=e, n=gnd)', typed)), 10, 'o tipo a tem 1 ohm');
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
