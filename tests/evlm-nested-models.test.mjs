// Peças internas de mesmo nome em modelos diferentes (docs/evlm/README.md, "Escopo dos submodelos"; docs/BIBLIOTECAS-COMPONENTES.md, PR A):
// cada modelo usa a sua, no texto, por arquivo e por component(...); o editor grava no lugar certo; submodelos aninhados não se perdem ao salvar.
// Referência analítica: resistores em série em 10 V, I = 10 / (soma).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runEvlm, validateEvlm } from '../assets/js/evlm/run.js';
import { createEvlmDocument } from '../assets/js/evlm/edit.js';
import { applyDiagram } from '../assets/js/evlm/fastsim-sync.js';
import { printEvlmModel } from '../assets/js/evlm/fastsim-print.js';
import { runModel } from '../assets/js/fastsim/runner.js';
import { makeLoader } from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'evlm-nested-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const run = (m, p) => runModel(m, p, { loader });
const PORTS = 'ports\np = electrical()\nn = electrical()\nend\n';
const resistor = (name, R) => `model ${name}\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=${R})\nend\nend\n`;
const model = (name, lines, inner = '', head = '') => `model ${name}\n${head}${PORTS}netlist\n${lines}\nend\n${inner}end\n`;
const withCell = (name, R) => model(name, 'X1 = celula(p=p, n=n)', resistor('celula', R));
const main = (net, subs = '', params = '') => `evlm 1\nmodel t\n${params ? `parameters\n${params}\nend\n` : ''}netlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nAM = ammeter(p=a, n=b, i=ia)\n${net}\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n${subs}end\n`;
const SERIES = 'X = buck(p=b, n=c)\nY = boost(p=c, n=gnd)';
const current = async (text, files = {}) => {
  const r = await runEvlm(text, { run, lang: 'pt-BR', files, path: 't.evlm' });
  assert.ok(r.ok, JSON.stringify(r.problems));
  return Array.from(r.signals.AM).at(-1);
};
const near = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-9, `${label}: ${a} != ${b}`);

test('cada modelo usa a sua peça interna', async () => {
  near(await current(main(SERIES, withCell('buck', 10) + withCell('boost', 40))), 0.2, '10 + 40');
  near(await current(main(SERIES, withCell('boost', 40) + withCell('buck', 10))), 0.2, 'a ordem no texto não importa');
  near(await current(main(`${'X = buck(p=b, n=c)'}\nY = celula(p=c, n=gnd)`, withCell('buck', 10) + resistor('celula', 90))), 0.1, 'a do principal e a de dentro');
});

test('três níveis, nome do principal repetido e nome próprio já usado', async () => {
  const deep = model('boost', 'X1 = meio(p=p, n=n)', model('meio', 'X1 = celula(p=p, n=m)\nX2 = celula(p=m, n=n)', resistor('celula', 20)));
  near(await current(main(SERIES, withCell('buck', 10) + deep)), 0.2, 'neto');
  near(await current(main(SERIES, model('buck', 'X1 = t(p=p, n=n)', resistor('t', 10)) + withCell('boost', 40))), 0.2, 'peça com o nome do principal');
  const text = main(`${SERIES.replace('n=gnd', 'n=d')}\nZ = boost_celula(p=d, n=gnd)`, withCell('buck', 10) + withCell('boost', 40) + resistor('boost_celula', 50));
  near(await current(text), 0.1, 'boost_celula já existe no texto');
});

test('component(), #nome e interface= seguem o escopo', async () => {
  const cell = (name, R, ref) => model(name, 'X1 = P(p=p, n=n)', `model Bip\n${PORTS}end\n${resistor('celula', R)}`, `parameters\nP = param(component(${ref}), interface=Bip)\nend\n`);
  near(await current(main(SERIES, cell('buck', 10, 'celula') + cell('boost', 40, "'#celula'"))), 0.2, 'descritores locais');
});

test('por arquivo: a peça é a do modelo pedido', async () => {
  const lib = `evlm 1\nmodel lib\n${withCell('buck', 10)}${withCell('boost', 40)}end\n`;
  const one = (n) => main('X = B(p=b, n=gnd)', '', `B = param(component('lib.evlm#${n}'))`);
  near(await current(one('buck'), { 'lib.evlm': lib }), 1, 'buck');
  near(await current(one('boost'), { 'lib.evlm': lib }), 0.25, 'boost');
});

test('dois submodelos de mesmo nome no mesmo modelo são erro, e as mensagens usam o nome do texto', () => {
  const twice = validateEvlm(main('X = a1(p=b, n=gnd)', resistor('a1', 1) + resistor('a1', 2)), { lang: 'pt-BR' });
  assert.ok(!twice.ok && twice.problems.some((p) => /a1/.test(p.message) && p.severity === 'error'));
  const bad = withCell('boost', 40).replace('X1 = celula(p=p, n=n)', 'X1 = celula(p=p, n=n, Q=3)');
  const v = validateEvlm(main(SERIES, withCell('buck', 10) + bad), { lang: 'pt-BR' });
  assert.ok(!v.ok);
  assert.ok(v.problems.every((p) => !/boost_celula/.test(p.message)), JSON.stringify(v.problems));
});

test('arquivo externo: a repetição é conferida no escopo original, antes de os modelos ficarem lado a lado', async () => {
  const pick = (n) => main('X = B(p=b, n=gnd)', '', `B = param(component('lib.evlm#${n}'))`);
  const problems = (text, lib) => validateEvlm(text, { lang: 'pt-BR', files: { 'lib.evlm': lib }, path: 't.evlm' }).problems.filter((p) => p.severity === 'error');
  // três (e quatro) peças `celula`, cada uma no seu modelo: válido, e cada modelo usa a sua
  const four = `evlm 1\nmodel lib\n${withCell('m1', 10)}${withCell('m2', 20)}${withCell('m3', 40)}${withCell('m4', 50)}end\n`;
  for (const [n, R] of [['m1', 10], ['m2', 20], ['m3', 40], ['m4', 50]]) {
    assert.deepEqual(problems(pick(n), four), [], n);
    near(await current(pick(n), { 'lib.evlm': four }), 10 / R, n);
  }
  // duas `celula` no mesmo modelo do arquivo: erro, com o arquivo e a linha dele; no primeiro nível e dentro de um modelo
  const twice = resistor('celula', 10) + resistor('celula', 40);
  for (const lib of [`evlm 1\nmodel lib\n${withCell('m1', 10)}${twice}end\n`, `evlm 1\nmodel lib\n${model('m1', 'X1 = celula(p=p, n=n)', twice)}end\n`]) {
    const line = lib.slice(0, lib.lastIndexOf('model celula')).split('\n').length;
    const e = problems(pick('m1'), lib);
    assert.equal(e.length, 1, JSON.stringify(e));
    assert.match(e[0].message, new RegExp(`^lib\\.evlm:${line}: .*celula`));
  }
});

test('sem nomes repetidos, os nomes do modelo são os do texto', () => {
  const v = validateEvlm(main('X = buck(p=b, n=gnd)', withCell('buck', 10)));
  assert.deepEqual(Object.keys(v.compiled.model.submodels).sort(), ['buck', 'celula']);
  assert.ok(Object.values(v.compiled.ir.models).every((m) => !('sourceName' in m)));
});

test('o editor altera, acrescenta e renomeia na peça certa, sem mexer na outra', () => {
  const text = main(SERIES, withCell('buck', 10) + withCell('boost', 40));
  const doc = createEvlmDocument(text);
  assert.deepEqual(Object.keys(doc.view.model.submodels).sort(), ['boost', 'boost_celula', 'buck', 'celula']);
  const m = structuredClone(doc.view.model);
  m.submodels.boost_celula.diagram.components.find((c) => c.id === 'R1').params.R = '70';
  applyDiagram(doc, m, doc.viewRevision);
  assert.equal(doc.text, text.replace('R=40', 'R=70'));
  doc.undo();
  doc.edit('renameModel', { from: 'boost_celula', to: 'ramo' }, doc.viewRevision);
  assert.equal(doc.text, main(SERIES, withCell('buck', 10) + model('boost', 'X1 = ramo(p=p, n=n)', resistor('ramo', 40))));
  doc.undo();
  // uma segunda instância da peça de boost, posta no diagrama: a linha usa o nome do texto
  const n = structuredClone(doc.view.model), d = n.submodels.boost.diagram, x1 = d.components.find((c) => c.id === 'X1');
  d.components.push({ ...structuredClone(x1), id: 'X9', position: { x: x1.position.x + 2000, y: x1.position.y + 2000 } });
  applyDiagram(doc, n, doc.viewRevision);
  assert.match(doc.text, /X9 = celula\(/);
  assert.doesNotMatch(doc.text, /boost_celula/);
});

test('submodelos dentro de submodelos (modelo em JSON) são gravados no .evlm e simulam igual', async () => {
  const leaf = (R) => ({ format: 'eevl-fastsim-model', version: 1, name: 'celula', netlist: { components: [
    { id: 'PP', type: 'port', params: { name: 'p', portKind: 'e' }, ports: { a: 'p' } }, { id: 'PN', type: 'port', params: { name: 'n', portKind: 'e' }, ports: { a: 'n' } },
    { id: 'R1', type: 'resistor', params: { R: String(R) }, ports: { p: 'p', n: 'n' } }] } });
  const outer = (R) => { const s = leaf(R); s.netlist.components[2] = { id: 'X1', type: 'celula', params: {}, ports: { p: 'p', n: 'n' } }; s.submodels = { celula: leaf(R) }; return s; };
  const base = validateEvlm(main(SERIES, resistor('buck', 1) + resistor('boost', 1))).compiled.model;
  const json = { ...structuredClone(base), submodels: { buck: outer(10), boost: outer(40) } };
  const direct = await runModel(structuredClone(json), {}, { loader });
  near(Array.from(direct.signals.AM).at(-1), 0.2, 'JSON');
  const { text } = printEvlmModel(json);
  assert.equal(text.match(/model celula/g).length, 2);
  near(await current(text), 0.2, 'depois de salvar');
  assert.equal(printEvlmModel(json).text, text, 'estável');
});
