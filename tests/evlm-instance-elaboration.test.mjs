// Cada instância monta o submodelo com os próprios valores (docs/COMPONENTES-PERSONALIZADOS.md, F1): variants, parâmetros estruturais e constantes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { evlmView } from '../assets/js/evlm/fastsim-view.js';
import { compileEvlm, classifyChange } from '../assets/js/evlm/compile-fastsim.js';
import { FASTSIM_ENGINE } from '../assets/js/evlm/fastsim-engine.js';
import { expandEvlm, MAX_VERSIONS } from '../assets/js/evlm/expand.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { prepareDocumentRun } from '../assets/js/evlm/fastsim-run.js';
import { flattenModel } from '../assets/js/fastsim/model.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { makeLoader } from './helpers/harness.mjs';

const loader = makeLoader(mkdtempSync(join(tmpdir(), 'evlm-inst-')));
const PORTS = 'ports\np = electrical()\nn = electrical()\nend\n';
/** Um circuito de 20 V com um amperímetro por instância: `insts` = {A: "conv(tipo='b')"}; a corrente final de cada uma. */
const bench = (insts, subs, { params = '', init = '' } = {}) => `evlm 1\nmodel t\n${params ? `parameters\n${params}\nend\n` : ''}${init ? `\`\`\`evls init\n${init}\n\`\`\`\n` : ''}netlist\nG = ground(p=gnd)\nV1 = vdc(p=x, n=gnd, V=20)\n`
  + Object.entries(insts).map(([k, call]) => { const [, type, rest] = /^(\w+)\((.*)\)$/.exec(call); return `I${k} = ammeter(p=x, n=n${k})\n${k} = ${type}(p=n${k}, n=gnd${rest ? `, ${rest}` : ''})\n`; }).join('')
  + `end\nsimulation = transient(tStop=1e-4, dt=1e-5)\n${subs}end\n`;
const last = (r, k) => r.signals[`I${k}`].at(-1);
async function currents(text, values = {}) {
  const r = await runEvlm(text, { values, lang: 'pt-BR', run: (m, p) => runModel(m, p, { loader }) });
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  return Object.fromEntries(Object.keys(r.signals).filter((k) => /^I\w+$/.test(k)).map((k) => [k.slice(1), Number(r.signals[k].at(-1).toPrecision(9))]));
}
const CONV = `model conv\n${PORTS}parameters\ntipo = param('a', choices=['a', 'b'])\nR = param(2)\nend\nvariants tipo\ncase 'a'\nnetlist\nR1 = resistor(p=p, n=n, R=R)\nend\ncase 'b'\nnetlist\nR1 = resistor(p=p, n=m, R=9*R)\nR2 = resistor(p=m, n=n, R=R)\nend\nend\nend\n`;
const BANK = `model bank\n${PORTS}parameters\nN = param(1, min=1, structural=true)\nR = param(20)\nend\nrequirements\nr1 = require(N <= 5, message='No máximo cinco')\nend\nnetlist\nfor k = 1:N\nR(k) = resistor(p=p, n=n, R=R)\nend\nend\nend\n`;
const LOAD = `model load\n${PORTS}constants\nRd = const(V^2/P)\nRe = const(2*Rd)\nend\nparameters\nP = param(10)\nV = param(20)\nend\nnetlist\nR1 = resistor(p=p, n=n, R=Re/2)\nend\nend\n`;

test('duas instâncias de tipos diferentes no mesmo circuito, nas duas ordens', async () => {
  assert.deepEqual(await currents(bench({ A: 'conv()', B: "conv(tipo='b')" }, CONV)), { A: 10, B: 1 });
  assert.deepEqual(await currents(bench({ B: "conv(tipo='b')", A: 'conv()' }, CONV)), { A: 10, B: 1 });
  assert.deepEqual(await currents(bench({ A: "conv(tipo='a')", B: "conv(tipo='b', R=4)", C: "conv(tipo='b')" }, CONV)), { A: 10, B: 0.5, C: 1 });
});
test('parâmetro estrutural e constante por instância', async () => {
  assert.deepEqual(await currents(bench({ A: 'bank()', B: 'bank(N=3)', C: 'bank(N=2, R=10)' }, BANK)), { A: 1, B: 3, C: 4 });
  assert.deepEqual(await currents(bench({ A: 'load()', B: 'load(P=40)', C: 'load(P=40, V=40)' }, LOAD)), { A: 0.5, B: 2, C: 0.5 });
});
test('um padrão que lê outro parâmetro segue o valor que a instância dá', async () => {
  const sub = `model div\n${PORTS}parameters\na = param(1)\nb = param(a)\nc = param(2*b + k)\nend\nconstants\nk = const(a - 1)\nend\nnetlist\nR1 = resistor(p=p, n=m, R=b)\nR2 = resistor(p=m, n=n, R=c)\nend\nend\n`;
  // a=1: 1 + 2; a=4: 4 + 11; b dado, mesmo igual ao padrão, vale: 1 + (2 + 3); c dado: 4 + 1
  assert.deepEqual(await currents(bench({ A: 'div()', B: 'div(a=4)', C: 'div(a=4, b=1)', D: 'div(a=4, c=1)' }, sub)), { A: 6.66666667, B: 1.33333333, C: 3.33333333, D: 4 });
  // de um submodelo de fora, e pedido na simulação
  const outer = `model fora\n${PORTS}parameters\nq = param(1)\nr = param(q)\nend\nnetlist\nX1 = div(p=p, n=n, a=r)\nend\nend\n${sub}`, text = bench({ A: 'fora(q=4)', B: 'fora()', C: 'div(a=y)' }, outer, { params: 'x = param(1)\ny = param(x)' });
  assert.deepEqual(await currents(text), { A: 1.33333333, B: 6.66666667, C: 6.66666667 }); assert.deepEqual(await currents(text, { x: 4 }), { A: 1.33333333, B: 6.66666667, C: 1.33333333 });
  assert.deepEqual(await currents(text, { x: 4, y: 1 }), { A: 1.33333333, B: 6.66666667, C: 6.66666667 });
  // o init do submodelo já vê o valor certo
  const init = `model s\n${PORTS}parameters\na = param(1)\nb = param(a)\nend\n\`\`\`evls init\nRx = 2*b;\n\`\`\`\nnetlist\nR1 = resistor(p=p, n=n, R=Rx)\nend\nend\n`;
  assert.deepEqual(await currents(bench({ A: 's()', B: 's(a=5)' }, init)), { A: 10, B: 2 });
});
test('o valor vem de um parâmetro do modelo de cima, também com outro valor na simulação', async () => {
  const text = bench({ A: 'bank(N=M)', B: 'conv(tipo=t0)', C: 'load(P=10*M)' }, BANK + CONV + LOAD, { params: "M = param(2)\nt0 = param('b', choices=['a', 'b'])" });
  assert.deepEqual(await currents(text), { A: 2, B: 1, C: 1 });
  assert.deepEqual(await currents(text, { M: 4, t0: 'a' }), { A: 4, B: 10, C: 2 });
});
test('um submodelo passa a escolha adiante, e o mesmo nome vale diferente em cada nível', async () => {
  const stage = `model stage\n${PORTS}parameters\nM = param(1, structural=true)\nkind = param('a', choices=['a', 'b'])\nend\nnetlist\nX1 = bank(p=p, n=n, N=M)\nX2 = conv(p=p, n=n, tipo=kind)\nend\nend\n`;
  const r = await currents(bench({ A: 'stage()', B: 'stage(M=3)', C: "stage(M=2, kind='b')" }, stage.replace("kind = param('a', choices=['a', 'b'])", "kind = param('a', choices=['a', 'b'], structural=true)") + BANK + CONV, { params: 'M = param(5)' }));
  assert.deepEqual(r, { A: 11, B: 13, C: 3 });
});
test('cada índice de um for com o seu valor', async () => {
  const text = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=x, n=gnd, V=20)\nfor k = 1:3\nI(k) = ammeter(p=x, n=a(k))\nX(k) = bank(p=a(k), n=gnd, N=k)\nend\nend\nsimulation = transient(tStop=1e-4, dt=1e-5)\n${BANK}end\n`;
  const r = await runEvlm(text, { run: (m, p) => runModel(m, p, { loader }) });
  assert.deepEqual(Object.values(r.signals).map((s) => Number(s.at(-1).toPrecision(9))).sort(), [1, 2, 3]);
});
test('a constante refeita chega ao init, e a que usa o init vem depois dele; as linhas do init não mudam', async () => {
  const sub = `model load\n${PORTS}constants\nRd = const(400/P)\nend\nparameters\nP = param(10)\nend\n\`\`\`evls init\nRx = Rd/2;\n\`\`\`\nnetlist\nR1 = resistor(p=p, n=n, R=Rx)\nend\nend\n`;
  assert.deepEqual(await currents(bench({ A: 'load()', B: 'load(P=40)' }, sub)), { A: 1, B: 4 });
  const bad = sub.replace('Rx = Rd/2;', 'Rx = Rd/2;\nRy = nada(1);');
  await assert.rejects(runEvlm(bench({ B: 'load(P=40)' }, bad), { lang: 'pt-BR', run: (m, p) => runModel(m, p, { loader }) }), /linha 2/);
});
test('igual ao circuito montado à mão: a mesma netlist achatada', () => {
  const flat = (text) => { const c = compileEvlm(text, { engine: FASTSIM_ENGINE }); assert.ok(c.canSimulate, JSON.stringify(c.problems)); return flattenModel(c.model).components.map((x) => [x.type, x.id.split('/').pop(), Object.keys(x.ports).length]); };
  const byHand = CONV.replace("param('a'", "param('b'").replace('model conv', 'model convb');
  assert.deepEqual(flat(bench({ A: "conv(tipo='b')" }, CONV)), flat(bench({ A: 'convb()' }, byHand)));
});
test('requirements conferido com os valores da instância, e limite de montagens', () => {
  const p = validateEvlm(bench({ A: 'bank(N=6)' }, BANK), { lang: 'pt-BR' }).problems.filter((x) => x.severity === 'error');
  assert.deepEqual(p.map((x) => x.code), ['E115']); assert.match(p[0].message, /A: No máximo cinco/);
  const many = `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nfor k = 1:${MAX_VERSIONS + 5}\nX(k) = bank(p=gnd, n=gnd, N=k)\nend\nend\n${BANK.replace(/requirements[^]*?end\n/, '')}end\n`;
  assert.deepEqual(expandEvlm(many, { engine: FASTSIM_ENGINE }).errors.map((e) => e.kind), ['tooManyVersions']);
});
test('o editor vê uma definição só; mudar a escolha no inspetor, salvar e reabrir muda a simulação', async () => {
  const text = bench({ A: 'conv()', B: 'conv()' }, CONV), doc = createEvlmDocument(text, { lang: 'pt-BR' });
  assert.deepEqual(Object.keys(doc.view.model.submodels), ['conv']);
  const edited = structuredClone(doc.view.model), comp = edited.diagram.components.find((c) => c.id === 'B');
  comp.params.tipo = "'b'";
  applyDiagram(doc, edited, doc.view.viewRevision);
  assert.match(doc.text, /B = conv\(.*tipo='b'\)/);
  assert.deepEqual(Object.keys(doc.view.model.submodels), ['conv'], 'nenhuma montagem aparece como submodelo');
  assert.doesNotMatch(doc.text, /conv#|elaboration/);
  for (const t of [doc.text, createEvlmDocument(doc.text, { lang: 'pt-BR' }).text]) assert.deepEqual(await currents(t), { A: 10, B: 1 });
  const run = prepareDocumentRun({ doc, generated: false, textDirty: false, model: structuredClone(doc.view.model), lang: 'pt-BR', create: (t) => createEvlmDocument(t, { lang: 'pt-BR' }), print: () => '' });
  assert.equal(run.ok, true, JSON.stringify(run.reason));
  const r = await runModel(structuredClone(run.model), {}, { loader });
  assert.deepEqual([last(r, 'A'), last(r, 'B')].map((x) => Number(x.toPrecision(9))), [10, 1]);
});
test('mudar a escolha refaz o modelo; mover uma linha não', () => {
  const ir = (t) => compileEvlm(t, { engine: FASTSIM_ENGINE }).ir, a = bench({ A: 'conv()', B: 'bank(N=2)' }, CONV + BANK);
  assert.equal(classifyChange(ir(a), ir(a.replace('B = bank(p=nB, n=gnd, N=2)', 'B = bank(p=nB, n=gnd, N=3)'))).kind, 'structural');
  assert.notEqual(classifyChange(ir(a), ir(a.replace('netlist\nG', 'netlist\n% nota\nG'))).kind, 'structural');
  assert.equal(evlmView(a).model.submodels.bank.netlist?.components?.length ?? evlmView(a).model.submodels.bank.diagram.components.filter((c) => c.type === 'resistor').length > 0, true);
});
test('um aviso que só a montagem de uma instância tem aparece uma vez, com o nome dela, nas duas ordens', () => {
  const sub = (tb) => `model med\nports\nu = input()\ny = output()\nend\nparameters\ntaxa = param('igual', choices=['igual', 'outra', 'terceira'])\nend\nvariants taxa\n${[['igual', '2e-3'], ['outra', tb], ['terceira', tb]].map(([k, t]) => `case '${k}'\nnetlist\nB_${k} = sampler(u=u, y=ub, Ts=${t})\nend`).join('\n')}\nend\nnetlist\nA = sampler(u=u, y=ua, Ts=2e-3)\nS = script(fn=f, inputs=[ua, ub], outputs=[y], Ts=inherit)\nend\n\`\`\`evls functions\nfunction y = f(a, b, t)\ny = a + b;\nend\n\`\`\`\nend\n`;
  const rates = (lines, tb = '3e-3') => validateEvlm(`evlm 1\nmodel t\nnetlist\nV = constant(y=u, value=1)\n${lines.join('\n')}\nend\n${sub(tb)}end\n`, { lang: 'pt-BR' }).problems.filter((p) => /^W20[56]$/.test(p.code));
  const a = 'P = med(u=u, y=y1)', b = "Q = med(u=u, y=y2, taxa='outra')", c = "R = med(u=u, y=y3, taxa='outra')", d = "S = med(u=u, y=y4, taxa='terceira')";
  assert.deepEqual(rates([a]), []);
  for (const list of [[a, b, c], [b, c, a]]) {
    const w = rates(list);
    assert.deepEqual(w.map((x) => x.code), ['W206']); assert.match(w[0].message, /^Q \(med\): .*0\.002 s, 0\.003 s/);
  }
  assert.equal(rates([b, d]).length, 1, 'o mesmo aviso da mesma linha em duas montagens');
  assert.deepEqual(rates([a, b], '4e-3').map((x) => x.code), ['W205']);
  assert.deepEqual(rates([a, b], '2e-3'), []);
});
