// Bibliotecas `.evlib` (docs/EVLIB.md): formato, catálogo e cópia de componentes para o circuito do FastSim.
// Referência analítica dos circuitos: resistores em série em 10 V, I = 10 / (soma).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LIBRARY_LIMITS, bumpVersion, compareVersions, componentHash, componentInfo, freeComponentName, identFrom, moveComponent, newLibrary, parseLibrary, printLibrary, putComponent, removeComponent, renameComponent, withDetails, withNameAndTitle} from '../assets/js/component-library/format.js';
import {createLibraryStore} from '../assets/js/component-library/store.js';
import {createLibraryCatalog} from '../assets/js/component-library/catalog.js';
import {componentFromModel, missingPorts, placeComponent, readComponent, updateComponent, usedSubmodels} from '../assets/js/fastsim/component-library.js';
import {blockFromView, placeText, updateText} from '../assets/js/fastsim/component-text.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {applyDiagram} from '../assets/js/evlm/fastsim-sync.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {runEvlm} from '../assets/js/evlm/run.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {createFastSimRegistry, subTypeName} from '../assets/js/fastsim/submodel.js';
import {makeLoader} from './helpers/harness.mjs';

const dir = mkdtempSync(join(tmpdir(), 'evlib-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const PORTS = 'ports\np = electrical()\nn = electrical()\nend\n';
const cell = (R, name = 'celula') => `model ${name}\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=${R})\nend\nend\n`;
const comp = (name, R, extra = '') => `model ${name}\n${extra}${PORTS}netlist\nX1 = celula(p=p, n=n)\nend\n${cell(R)}end\n`;
const lib = (body, head = "id = 'joana.conversores'\nversion = '1.2.0'\n") => `evlib 1\nlibrary conversores\n${head}${body}end\n`;
const keys = (text) => parseLibrary(text).errors.map((e) => e.key ?? e.code);
const MAIN = (net, subs = '') => `evlm 1\nmodel t\nnetlist\nG = ground(p=gnd)\nV1 = vdc(p=a, n=gnd, V=10)\nAM = ammeter(p=a, n=b, i=ia)\n${net}\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n${subs}end\n`;
const current = async (text) => { const r = await runEvlm(text, {run: (m, p) => runModel(m, p, {loader}), lang: 'pt-BR'}); assert.ok(r.ok, JSON.stringify(r.problems)); return Array.from(r.signals.AM).at(-1); };
const near = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-9, `${label}: ${a} != ${b}`);
const read = (text) => { const r = readComponent(text); assert.ok(r.ok, JSON.stringify(r.problems)); return r; };

test('o formato: metadados, só o primeiro nível é componente, comentários e ida e volta', () => {
  const text = `% uma biblioteca\nevlib 1  % formato\n% outra linha\nlibrary conversores\n  title = text(pt_BR='Conversores d''água', en='Converters')\n  id = 'joana.conversores'\n  version = '1.2.0'\n  authors = ['Joana', 'José']\n  license = 'CC-BY-4.0'\n\n  model buck  % o abaixador\n    ${PORTS.replace(/\n/g, '\n    ')}netlist\n      X1 = celula(p=p, n=n)  % a peça\n    end\n    model celula\n      ports\n        p = electrical()\n        n = electrical()\n      end\n    end\n  end\nend\n`;
  const r = parseLibrary(text);
  assert.deepEqual(r.errors, []);
  const {components, ...meta} = r.library;
  assert.deepEqual(meta, {name: 'conversores', id: 'joana.conversores', version: '1.2.0', title: {'pt-BR': "Conversores d'água", en: 'Converters'}, description: {}, authors: ['Joana', 'José'], license: 'CC-BY-4.0'});
  assert.deepEqual(components.map((c) => c.name), ['buck']);
  assert.match(components[0].text, /^model buck {2}% o abaixador\n/);
  const again = printLibrary(r.library);
  assert.deepEqual(parseLibrary(again).library, r.library);
  assert.equal(printLibrary(parseLibrary(again).library), again);
  assert.deepEqual(parseLibrary(text.replace(/\n/g, '\r\n')).library, r.library, 'CRLF');
  assert.deepEqual(parseLibrary(`\uFEFF${text}`).library, r.library, 'BOM');
});

test('o formato recusa o que não é biblioteca, com a linha', () => {
  assert.deepEqual(keys(lib('')), []);
  assert.deepEqual(keys('evlm 1\nmodel a\nend\n'), ['header']);
  assert.deepEqual(keys(''), ['header']);
  assert.deepEqual(keys(lib('').replace('evlib 1', 'evlib 2')), ['newer']);
  assert.deepEqual(keys(lib('').replace('evlib 1', 'evlib 0')), ['header']);
  assert.deepEqual(keys(lib('', "version = '1.0.0'\n")), ['id']);
  assert.deepEqual(keys(lib('', "id = 'Joana'\nversion = '1.0'\n")), ['id', 'version']);
  assert.deepEqual(keys(lib("id = 'a.b'\n")), ['twice']);
  assert.deepEqual(keys(lib('license = 3\nauthors = 3\ntitle = 3\ncor = 3\n')), ['metaString', 'metaList', 'metaText', 'unknownLine']);
  assert.deepEqual(keys(lib('simulation = transient(tStop=1)\nnetlist\nend\n')), ['unknownLine', 'onlyModels']);
  assert.deepEqual(keys(lib(comp('a__b', 1))), ['componentName']);
  assert.deepEqual(keys(lib(comp('constructor', 1))), ['componentName']);
  const e = parseLibrary(lib(comp('buck', 1) + comp('buck', 2))).errors;
  assert.deepEqual(e.map((x) => [x.key, x.params.name, x.line]), [['sameName', 'buck', 23]]);
  assert.deepEqual(keys(lib(comp('buck', 1).replace(cell(1), cell(1) + cell(2)))), ['sameName'], 'peças repetidas no mesmo modelo');
  assert.deepEqual(keys(lib(comp('a', 1) + comp('b', 2) + comp('c', 3))), [], 'cada componente com a sua celula');
  assert.deepEqual(keys(lib(`title = text(en='${'x'.repeat(LIBRARY_LIMITS.title + 1)}')\n`)), ['tooLong']);
  assert.deepEqual(keys(lib(`% ${'x'.repeat(LIBRARY_LIMITS.bytes)}\n`)), ['tooBig']);
  const syntax = parseLibrary(lib('model a\nnetlist\nR1 = = 3\nend\nend\n')).errors;
  assert.equal(syntax[0].line, 7, JSON.stringify(syntax));
});

test('hash: comentários, espaços, título de outro componente e procedência não contam; um valor conta', () => {
  const a = comp('buck', 10).trimEnd(), h = componentHash(a);
  assert.equal(componentHash(a.replace('model buck', 'model   buck % nota').replace(/\n/g, '\n\n')), h);
  assert.equal(componentHash(a.replace('model buck\n', "model buck\nprovenance = source(library='x.y', version='1.0.0')\n")), h);
  assert.equal(componentHash(a.replace('model buck\n', "model buck\ntitle = text(en='50% off')\n")) === h, false, 'um % dentro de um texto não é comentário');
  assert.notEqual(componentHash(a.replace('R=10', 'R=11')), h);
});

test('versões, nomes e mudanças na biblioteca', () => {
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
  assert.deepEqual(['major', 'minor', 'patch'].map((k) => bumpVersion('1.2.3', k)), ['2.0.0', '1.3.0', '1.2.4']);
  assert.equal(identFrom('Buck síncrono (2 kW)'), 'Buck_sincrono_2_kW');
  assert.equal(identFrom('123'), 'componente');
  let l = newLibrary('Meus conversores', {taken: ['user.meus_conversores']});
  assert.equal(l.id, 'user.meus_conversores-2');
  l = putComponent(putComponent(l, comp('buck', 10).trimEnd()), comp('boost', 40).trimEnd());
  assert.equal(l.version, '1.2.0');
  assert.throws(() => putComponent(l, comp('buck', 5).trimEnd()), /já existe/);
  assert.equal(putComponent(l, comp('buck', 5).trimEnd(), {replace: true}).components[0].text.includes('R=5'), true);
  assert.equal(freeComponentName(l, 'buck'), 'buck_2');
  assert.deepEqual(moveComponent(l, 'boost', -1).components.map((c) => c.name), ['boost', 'buck']);
  assert.equal(moveComponent(l, 'boost', 1), l, 'fora da lista: nada muda');
  const r = renameComponent(l, 'buck', {name: 'abaixador', title: {'pt-BR': "O 'meu'"}});
  assert.deepEqual(componentInfo(r.components[0].text), {name: 'abaixador', title: {'pt-BR': "O 'meu'"}, description: {}, references: [], simulators: ['fastsim']});
  assert.equal(r.version, '2.0.0');
  assert.deepEqual(removeComponent(l, 'buck').components.map((c) => c.name), ['boost']);
  assert.deepEqual(parseLibrary(printLibrary(r)).library, r);
  const back = withNameAndTitle(r.components[0].text, {name: 'buck', title: {}});
  assert.equal(back, comp('buck', 10).trimEnd(), 'tirar o título devolve o texto');
});

test('autoria, licença e descrição: aparadas, sem repetição, no arquivo; sem mudança, a versão fica', () => {
  const l = {...newLibrary('Meus'), description: {en: 'Mine'}};
  const d = withDetails(l, {authors: [' Joana  Silva ', '', 'José', 'Joana Silva'], license: ' CC-BY-4.0\n', description: {en: 'Mine', 'pt-BR': "Meus 'conversores'\nprontos"}});
  assert.deepEqual([d.authors, d.license, d.description, d.version], [['Joana Silva', 'José'], 'CC-BY-4.0', {en: 'Mine', 'pt-BR': "Meus 'conversores' prontos"}, '1.0.1']);
  assert.deepEqual(parseLibrary(printLibrary(d)).library, d);
  assert.equal(withDetails(d, {authors: ['Joana Silva', 'José']}), d);
  assert.deepEqual(withDetails(d, {authors: [], license: '', description: {en: 'Mine', 'pt-BR': ' '}}).description, {en: 'Mine'}, 'apagar um idioma não apaga o outro');
});

test('catálogo: criar, editar, instalar com conflito, ids reservados e texto que não se lê', async () => {
  const catalog = createLibraryCatalog({store: createLibraryStore({indexedDB: null, BroadcastChannel: null})});
  assert.equal(catalog.persistent, false);
  await catalog.load();
  const id = await catalog.create('Meus', {lang: 'pt-BR'});
  await catalog.edit(id, (l) => putComponent(l, comp('buck', 10).trimEnd()));
  assert.deepEqual(catalog.entries.map((e) => [e.id, e.enabled, e.library.components.length]), [['user.meus', true, 1]]);
  await assert.rejects(catalog.edit(id, () => { throw new Error('não'); }), /não/);
  await assert.rejects(catalog.edit(id, (l) => ({...l, id: 'X'})), (e) => e.kind === 'invalid');
  assert.equal(catalog.entries[0].library.components.length, 1, 'um erro não muda nada');
  const file = lib(comp('buck', 10));
  assert.equal(catalog.check(file).status, 'new');
  await catalog.install(file);
  assert.equal(catalog.check(file.replace('evlib 1', 'evlib 1 % nota')).status, 'same');
  const v2 = file.replace('1.2.0', '2.0.0').replace('R=10', 'R=12');
  assert.equal(catalog.check(v2).status, 'changed');
  await assert.rejects(catalog.install(v2), (e) => e.kind === 'conflict');
  assert.equal(await catalog.install(v2, {mode: 'copy'}), 'joana.conversores-2');
  await catalog.setEnabled('joana.conversores', false);
  await catalog.install(v2, {mode: 'replace'});
  const e = catalog.entries.find((x) => x.id === 'joana.conversores');
  assert.deepEqual([e.library.version, e.enabled], ['2.0.0', false], 'substituir mantém a escolha de não mostrar');
  assert.equal(catalog.check(file.replace('joana.', 'eevl.')).errors[0].key, 'reserved');
  await catalog.remove('joana.conversores');
  assert.deepEqual(catalog.entries.map((x) => x.id), ['user.meus', 'joana.conversores-2']);
});

test('armazenamento: o banco que não abre dá lugar à memória em qualquer ordem; um erro depois de aberto não é escondido', async () => {
  const later = (r, name, result) => { queueMicrotask(() => { r.result = result; r[name]?.(); }); return r; };
  const warn = console.warn; console.warn = () => {};
  try {
    for (const first of ['change', 'list']) {
      const s = createLibraryStore({indexedDB: {open: () => later({error: new Error('sem acesso')}, 'onerror')}, BroadcastChannel: null});
      if (first === 'list') assert.deepEqual(await s.list(), []);
      await s.change('a.b', () => ({text: 'x', order: 1}));
      assert.deepEqual([(await s.list()).map((r) => r.id), s.persistent], [['a.b'], false], first);
    }
    const thrown = createLibraryStore({indexedDB: {open() { throw new Error('SecurityError'); }}, BroadcastChannel: null});
    await thrown.change('a.b', () => ({text: 'x'}));
    assert.equal(thrown.persistent, false, 'open que lança');
  } finally { console.warn = warn; }
  // aberto, mas sem espaço para gravar: o erro aparece, e continua a ser o banco
  let told = 0;
  const full = new Error('QuotaExceededError');
  const db = {transaction: () => { const tx = {error: full, objectStore: () => ({get: () => later({}, 'onsuccess', undefined), put: () => queueMicrotask(() => tx.onabort()), getAll: () => later({}, 'onsuccess', [])})}; return tx; }};
  const s = createLibraryStore({indexedDB: {open: () => later({}, 'onsuccess', db)}, BroadcastChannel: null});
  s.subscribe(() => told++);
  await assert.rejects(s.change('a.b', () => ({text: 'x'})), (e) => e === full);
  assert.deepEqual([await s.list(), s.persistent, told], [[], true, 0], 'nada é dado como guardado');
});

test('do circuito para a biblioteca: só o que o componente usa, com as peças dentro e os nomes do texto', () => {
  const doc = createEvlmDocument(MAIN('X = buck(p=b, n=c)\nY = boost(p=c, n=gnd)', comp('buck', 10) + comp('boost', 40, "title = text(pt_BR='Elevador')\nparameters\nK = param(2, unit='V', label='Ganho', min=1, max=5)\nend\n") + cell(9, 'outro')));
  const m = doc.view.model;
  assert.deepEqual(usedSubmodels(m.submodels, 'boost'), ['boost_celula']);
  const text = componentFromModel(m, 'boost', {name: 'boost', view: doc.view});
  assert.match(text, /model celula/); assert.doesNotMatch(text, /boost_celula|outro/);
  assert.match(text, /K = param\(2, unit='V', label='Ganho', min=1, max=5\)/);
  assert.deepEqual(componentInfo(text).title, {'pt-BR': 'Elevador'});
  assert.throws(() => componentFromModel({...m, submodels: {vazio: {name: 'vazio', diagram: null, netlist: {components: []}}}}, 'vazio', {name: 'vazio'}), (e) => e.kind === 'noPorts');
  assert.throws(() => componentFromModel(m, 'nada', {name: 'nada'}), (e) => e.kind === 'missing');
});

test('o próprio modelo aberto vira componente quando tem portas, sem os ajustes da simulação nem o script final', () => {
  const doc = createEvlmDocument(`evlm 1\nmodel filtro\n${PORTS}netlist\nX1 = celula(p=p, n=n)\nend\nsimulation = transient(tStop=1e-3, dt=1e-5)\n\`\`\`evls post\ny = 1;\n\`\`\`\n${cell(10)}end\n`);
  const text = componentFromModel(doc.view.model, null, {name: 'filtro', view: doc.view});
  assert.doesNotMatch(text, /simulation|post/);
  assert.deepEqual(Object.keys(read(text).submodels).sort(), ['celula', 'filtro']);
  const plain = createEvlmDocument(MAIN('R = resistor(p=b, n=gnd, R=1)'));
  assert.throws(() => componentFromModel(plain.view.model, null, {name: 'x'}), (e) => e.kind === 'noPorts');
});

test('o que não serve como componente é recusado, com a linha', () => {
  assert.equal(readComponent('model a\nnetlist\nC = constant(y=x, value=1)\nG1 = gain(u=x, y=z, K=2)\nend\nend').problems.at(-1).kind, 'noPorts');
  const unknown = readComponent(`model a\n${PORTS}netlist\nQ = bloco_do_futuro(p=p, n=n)\nend\nend`);
  assert.ok(!unknown.ok && unknown.problems[0].line === 7, JSON.stringify(unknown.problems));
});

// Componentes com escolhas: o texto inteiro vai e volta, e cada instância usa a sua opção.
const TWO = `model v   % dois tipos\n${PORTS}parameters\ntipo = param('a', choices=['a', 'b'])\nend\nvariants tipo\ncase 'a'\nnetlist\nR1 = resistor(p=p, n=n, R=1)\nend\ncase 'b'\nnetlist\nX1 = celula(p=p, n=n)\nend\nend\nend\n`;
const BANK = `model bank\nparameters\nN = param(2, structural=true)\nend\n${PORTS}netlist\nfor k = 1:N\nR(k) = resistor(p=p, n=n, R=6)\nend\nend\nend\n`;
const PICK = `model pick\nparameters\nL = param(component('resistor', R=4))\nend\n${PORTS}netlist\nX = L(p=p, n=n)\nend\nend\n`;
const open = (net, subs) => createEvlmDocument(MAIN(net, subs));
const fromText = (doc, key, extra = {}) => componentFromModel(doc.view.model, key, {name: key, view: doc.view, ...extra});
const refused = (kind, params) => (e) => { assert.equal(e.kind, kind, e.stack); if (params) assert.deepEqual(e.params, params); return true; };

test('componente com escolhas: vai para a biblioteca com todas as opções, os comentários e a peça que só uma opção usa', async () => {
  const doc = open('X = v(p=b, n=gnd)', TWO + cell(5)), text = fromText(doc, 'v', {name: 'meu', title: {'pt-BR': 'Meu'}});
  assert.match(text, /^model meu {3}% dois tipos\n/); assert.match(text, /title = text\(pt_BR='Meu'\)/); assert.match(text, /case 'b'/); assert.match(text, /\n {2}model celula\n/);
  const r = read(text); assert.deepEqual(r.choices, {kind: 'variants', params: {name: 'tipo'}});
  assert.equal(parseLibrary(printLibrary(putComponent(newLibrary('x', {id: 'user.x'}), text))).library.components[0].text, text, 'ida e volta do arquivo');
  const other = open('X = resistor(p=b, n=gnd, R=1)', cell(100)), p = placeText(other, r, {library: 'user.x', version: '1.0.0', component: 'meu', sha256: r.sha256});
  assert.equal(p.key, 'meu'); assert.deepEqual(p.added, ['meu', 'meu_celula'], 'a peça de mesmo nome que já estava no circuito continua dela');
  assert.equal(p.view.model.submodels.meu.provenance.version, '1.0.0'); assert.equal(String(p.view.model.submodels.celula.diagram.components[0].params.R), '100');
  for (const [call, i] of [['meu(p=b, n=gnd)', 10], ["meu(p=b, n=gnd, tipo='b')", 2], ['celula(p=b, n=gnd)', 0.1]]) near(await current(other.text.replace('resistor(p=b, n=gnd, R=1)', call)), i, call);
  assert.equal(fromText(other, 'meu'), text.replace("title = text(pt_BR='Meu')", `provenance = source(library='user.x', version='1.0.0', component='meu', sha256='${r.sha256}')\n  title = text(pt_BR='Meu')`), 'de novo para a biblioteca: o mesmo texto, com o crédito');
});

test('parâmetro estrutural e parâmetro de modelo também são copiados', async () => {
  const doc = open('X = resistor(p=b, n=gnd, R=1)', ''), bank = read(fromText(open('X = bank(p=b, n=gnd)', BANK), 'bank')), pick = read(fromText(open('X = pick(p=b, n=gnd)', PICK), 'pick'));
  assert.equal(bank.choices.kind, 'structural'); assert.equal(pick.choices.kind, 'replaceable');
  placeText(doc, bank); placeText(doc, pick);
  for (const [call, i] of [['bank(p=b, n=gnd)', 10 / 3], ['bank(p=b, n=gnd, N=3)', 5], ['pick(p=b, n=gnd)', 2.5]]) near(await current(doc.text.replace('resistor(p=b, n=gnd, R=1)', call)), i, call);
});

test('com escolhas: o igual é reaproveitado, outra versão entra ao lado, desfazer tira, e um nome já usado não se mistura', () => {
  const doc = open('X = resistor(p=b, n=gnd, R=1)', ''), before = doc.text, v1 = read(fromText(open('X = v(p=b, n=gnd)', TWO + cell(5)), 'v')), v2 = read(v1.text.replace('R=1)', 'R=3)'));
  placeText(doc, v1, {library: 'user.x', version: '1.0.0'}); const once = doc.text;
  assert.deepEqual(placeText(doc, v1).added, []); assert.equal(doc.text, once);
  assert.equal(placeText(doc, v2).key, 'v_2'); assert.equal(placeText(doc, v2).key, 'v_2'); assert.equal(Object.keys(doc.view.model.submodels).length, 4);
  doc.undo(); assert.equal(doc.text, once); doc.undo(); assert.equal(doc.text, before);
  // uma peça interna de outro componente tem o nome do novo: o novo muda de nome, e ela não
  const inner = open('X = caixa(p=b, n=gnd)', `model caixa\n${PORTS}netlist\nX1 = v(p=p, n=n)\nend\n${cell(9, 'v')}end\n`);
  assert.equal(placeText(inner, v1).key, 'v_2'); assert.ok(inner.view.model.submodels.v);
});

test('com escolhas: atualizar a cópia troca o bloco, tira as peças que só ela usava e mantém as instâncias', async () => {
  const doc = open("X = v(p=b, n=c, tipo='b')\nY = celula(p=c, n=gnd)", `${TWO.replace('% dois tipos', '')}${cell(5)}`);
  assert.deepEqual(missingPorts(doc.view.model.submodels.v, read(TWO.replace("X1 = celula(p=p, n=n)", 'R2 = resistor(p=p, n=n, R=7)').trimEnd())), []);
  updateText(doc, 'v', read(TWO.replace('X1 = celula(p=p, n=n)', 'R2 = resistor(p=p, n=n, R=7)').trimEnd()), {library: 'user.x', version: '2.0.0'});
  assert.ok(doc.view.model.submodels.celula, 'outra instância usa a célula: ela fica'); assert.equal(doc.view.model.submodels.v.provenance.version, '2.0.0'); near(await current(doc.text), 10 / 12, 'nova versão, mesma escolha');
  const alone = open("X = v(p=b, n=gnd, tipo='b')", TWO + cell(5));
  updateText(alone, 'v', read(TWO.replace('X1 = celula(p=p, n=n)', 'R2 = resistor(p=p, n=n, R=7)').trimEnd()));
  assert.deepEqual(Object.keys(alone.view.model.submodels), ['v'], 'a célula só servia à cópia antiga');
});

test('com escolhas: uma versão nova que não tem o tipo usado numa instância é recusada, e nada muda', async () => {
  const doc = open("X = v(p=b, n=gnd, tipo='b')", TWO + cell(5)), before = doc.text, revision = doc.revision;
  const only = read(`model v\n${PORTS}parameters\ntipo = param('a', choices=['a'])\nend\nvariants tipo\ncase 'a'\nnetlist\nR1 = resistor(p=p, n=n, R=1)\nend\nend\nend`);
  assert.throws(() => updateText(doc, 'v', only, {library: 'user.x', version: '2.0.0'}), (e) => refused('conflict')(e) && assert.match(e.params.message, /b .*a/) === undefined);
  assert.equal(doc.text, before); assert.equal(doc.revision, revision); assert.equal(doc.canUndo, false); assert.equal(doc.view.model.submodels.v.provenance, undefined);
  // fora dos limites da versão nova: também
  const bank = open('X = bank(p=b, n=gnd, N=3)', BANK), text = bank.text;
  assert.throws(() => updateText(bank, 'bank', read(BANK.replace('structural=true', 'structural=true, max=2').trimEnd())), refused('conflict')); assert.equal(bank.text, text);
  // a instância que usa um tipo que continua é atualizada; um parâmetro que deixou de existir sai da linha dela
  const ok = open("X = v(p=b, n=gnd, tipo='a')", TWO + cell(5)); updateText(ok, 'v', only); near(await current(ok.text), 10, 'mesmo tipo');
  const gone = open('X = bank(p=b, n=gnd, N=3)', BANK); updateText(gone, 'bank', read(cell(4, 'bank').trimEnd())); assert.match(gone.text, /X = bank\(p=b, n=gnd\)/); near(await current(gone.text), 2.5, 'sem o parâmetro');
});

test('com escolhas: o código de uma cerca vai e volta sem mudar uma letra', () => {
  const code = 'a = 1;   \n\n\n\nb = [1 2;  \n     3 4];\t\n%  fim  ', body = TWO.replace('variants tipo', `\`\`\`evls init\n${code}\n\`\`\`\nvariants tipo`);
  const of = (view, key) => view.model.submodels[key].scripts.init, doc = open('X = v(p=b, n=gnd)', body + cell(5)), first = of(doc.view, 'v');
  assert.ok(first.startsWith('a = 1;   \n\n\n\nb'), JSON.stringify(first));
  const stored = parseLibrary(printLibrary(putComponent(newLibrary('x', {id: 'user.x'}), fromText(doc, 'v')))).library.components[0].text, other = open('X = resistor(p=b, n=gnd, R=1)', '');
  const {key, view} = placeText(other, read(stored)); assert.equal(of(view, key), first); assert.equal(read(fromText(other, key)).submodels.v.scripts.init, first);
});

test('com escolhas: o que não dá para copiar é recusado, e nada muda', () => {
  assert.throws(() => blockFromView(open('X = v(p=b, n=gnd)', TWO + cell(5)).view, 'nada'), refused('missing', {name: 'nada'}));
  const file = open('X = a(p=b, n=gnd)', `model a\nparameters\nL = param(component('cargas/rl.evlm'))\nend\n${PORTS}netlist\nX = L(p=p, n=n)\nend\nend\n`);
  assert.throws(() => blockFromView(file.view, 'a'), refused('file', {name: 'cargas/rl.evlm'}));
  const doc = open('X = resistor(p=b, n=gnd, R=1)', ''), before = doc.text;
  assert.throws(() => placeText(doc, {key: 'z', text: `model z\n${PORTS}netlist\nR1 = resistor(p=p\nend\nend`})); assert.equal(doc.text, before);
});

test('o modelo principal com escolhas vira componente sem o que é do circuito nem os submodelos que não usa', () => {
  const doc = createEvlmDocument(`evlm 1\n${TWO.trimEnd().replace(/end$/, '')}simulation = transient(tStop=1e-3, dt=1e-5)\nprobes\nP1 = probe(net=p)\nend\n${cell(5)}${cell(7, 'sobra')}end\n`);
  const text = componentFromModel(doc.view.model, null, {name: 'v', view: doc.view});
  assert.doesNotMatch(text, /simulation|probes|sobra/); assert.match(text, /model celula/); read(text);
});

test('da biblioteca para o circuito: reaproveita o igual, separa versões e guarda a procedência', () => {
  const v1 = read(comp('buck', 10).trimEnd()), v2 = read(comp('buck', 20).trimEnd()), from = {library: 'user.x', version: '1.0.0', component: 'buck', sha256: v1.sha256};
  const one = placeComponent({}, v1, from);
  assert.deepEqual([one.key, one.added], ['buck', ['celula', 'buck']]);
  assert.deepEqual(one.submodels.buck.provenance, from);
  const again = placeComponent(one.submodels, v1, from);
  assert.deepEqual([again.key, again.added], ['buck', []], 'o mesmo conteúdo não duplica');
  const both = placeComponent(one.submodels, v2);
  assert.deepEqual([both.key, both.added], ['buck_2', ['celula_2', 'buck_2']]);
  assert.equal(both.submodels.buck_2.diagram.components.find((c) => c.id === 'X1').type, 'sub.celula_2');
  assert.deepEqual(both.submodels.buck, one.submodels.buck, 'a primeira cópia não muda');
  const edited = structuredClone(one.submodels); edited.celula.diagram.components.find((c) => c.id === 'R1').params.R = '99';
  assert.equal(placeComponent(edited, v1).key, 'buck_2', 'uma cópia modificada é preservada e a original entra ao lado');
  const shared = placeComponent(one.submodels, read(comp('boost', 10).trimEnd()));
  assert.deepEqual(shared.added, ['boost'], 'a peça igual é a mesma');
});

test('circuito com v1 e v2 da biblioteca: gravado no texto aberto, reaberto sem a biblioteca e simulado', async () => {
  const text = MAIN('X = resistor(p=b, n=c, R=50)\nY = resistor(p=c, n=gnd, R=50)', '% comentário do autor\n'), doc = createEvlmDocument(text), m = structuredClone(doc.view.model);
  const a = placeComponent(m.submodels, read(comp('buck', 10).trimEnd()), {library: 'user.x', title: "Do 'x'", version: '1.0.0', component: 'buck', sha256: 'a'.repeat(64), authors: 'Joana', license: 'CC-BY-4.0'});
  const b = placeComponent(a.submodels, read(comp('buck', 40).trimEnd()));
  m.submodels = b.submodels;
  // os dois resistores dão lugar aos componentes, no mesmo ponto do diagrama e com os fios refeitos pelos pinos
  const net = {...structuredClone(m), diagram: null, layout: undefined, wiring: undefined};
  const nl = createEvlmDocument(text).view.ir.models.t.components;
  net.netlist = {components: nl.map((c) => ({id: c.name, type: c.name === 'X' ? subTypeName(a.key) : c.name === 'Y' ? subTypeName(b.key) : c.type, params: c.name === 'V1' ? {V: '10'} : {}, ports: Object.fromEntries(Object.entries(c.pins).map(([p, x]) => [p, x.net]))}))};
  const printed = printEvlmModel(net).text;
  near(await current(printed), 0.2, 'modelo novo');
  const back = createEvlmDocument(printed).view.model;
  assert.deepEqual(back.submodels.buck.provenance, m.submodels.buck.provenance, 'a procedência sobrevive ao arquivo');
  assert.equal(placeComponent(back.submodels, read(comp('buck', 10).trimEnd())).added.length, 0, 'reaberto, o circuito reconhece a cópia');
  // num texto escrito pelo usuário, os submodelos novos entram no fim e o resto fica como estava
  applyDiagram(doc, m, doc.viewRevision);
  assert.match(doc.text, /% comentário do autor/);
  assert.match(doc.text, /provenance = source\(library='user\.x', title='Do ''x''', version='1\.0\.0'/);
  near(await current(doc.text.replace('X = resistor(p=b, n=c, R=50)', 'X = buck(p=b, n=c)').replace('Y = resistor(p=c, n=gnd, R=50)', 'Y = buck_2(p=c, n=gnd)')), 0.2, 'texto do usuário');
  assert.doesNotThrow(() => createFastSimRegistry(back.submodels));
});

test('os textos da interface existem nos três idiomas, com os mesmos campos', () => {
  const all = JSON.parse(readFileSync(new URL('../experiments/fast-sim/locales.json', import.meta.url), 'utf8')), fields = (t) => [...t.matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort();
  const own = Object.keys(all['pt-BR']).filter((k) => k.startsWith('lib.'));
  assert.ok(own.length > 80);
  for (const k of own) for (const l of ['en', 'es']) assert.deepEqual(fields(all[l][k] ?? ''), fields(all['pt-BR'][k]), `${l} ${k}`);
  const used = ['../assets/js/ui/component-library-panel.js', '../experiments/fast-sim/app.js', '../experiments/fast-sim/submodel-panel.js'].flatMap((f) => [...readFileSync(new URL(f, import.meta.url), 'utf8').matchAll(/'(lib\.[A-Za-z.]*[A-Za-z])'/g)].map((x) => x[1]));
  for (const k of used) assert.ok(all.en[k], k);
  const kinds = [...readFileSync(new URL('../assets/js/component-library/format.js', import.meta.url), 'utf8').matchAll(/fail\('(\w+)'/g)].map((x) => x[1]);
  for (const k of kinds) assert.ok(all.en[`lib.err.${k}`], k);
});

test('atualizar a cópia: mesmo nome no circuito, peças antigas saem, o que outros usam fica, porta que sumiu recusa', async () => {
  const from = {library: 'x.y', version: '2.0.0', component: 'buck', sha256: 'novo'};
  const root = (subs) => ({diagram: {components: [{type: subTypeName('buck_2')}, {type: subTypeName('outro')}]}, submodels: subs});
  // o circuito já tinha outro `buck`, então a cópia se chama buck_2; `outro` usa a mesma peça `celula`
  let subs = placeComponent({}, read(comp('outro', 10).trimEnd())).submodels;
  subs = {...subs, buck: read(`model buck\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=1)\nend\nend`).submodels.buck};
  const placed = placeComponent(subs, read(comp('buck', 40).trimEnd()), {...from, sha256: 'velho'});
  assert.equal(placed.key, 'buck_2'); assert.deepEqual(placed.added, ['celula_2', 'buck_2']);
  const next = read(comp('buck', 90).trimEnd().replaceAll('celula', 'nucleo')), r = updateComponent(root(placed.submodels), 'buck_2', next, from);
  assert.deepEqual(Object.keys(r.submodels).sort(), ['buck', 'buck_2', 'celula', 'nucleo', 'outro'], 'celula_2 saiu; a celula de `outro` ficou');
  assert.deepEqual(r.submodels.buck_2.provenance, from); assert.equal(r.submodels.buck_2.name, 'buck_2');
  assert.deepEqual(placed.submodels.buck_2.provenance.sha256, 'velho', 'a entrada não muda');
  assert.deepEqual(usedSubmodels(r.submodels, 'buck_2'), ['nucleo']);
  const text = printEvlmModel({name: 't', netlist: {components: []}, submodels: r.submodels}).text, blocks = text.slice(text.search(/^ {2}model /m), text.lastIndexOf('end'));
  near(await current(MAIN('X = buck_2(p=b, n=c)\nY = outro(p=c, n=gnd)', blocks)), 10 / 100, 'a cópia nova é a simulada');
  // a versão nova tem uma peça com o nome que a cópia tem no circuito, e outra com o do `buck` que já existia: ninguém se sobrescreve nem se chama
  for (const [part, name] of [['buck_2', 'buck_2_2'], ['buck_3', 'buck_3']]) {
    const u = updateComponent(root(placed.submodels), 'buck_2', read(comp('buck', 90).trimEnd().replaceAll('celula', part)), from);
    assert.deepEqual(Object.keys(u.submodels).sort(), ['buck', 'buck_2', name, 'celula', 'outro'].sort(), part);
    assert.deepEqual(usedSubmodels(u.submodels, 'buck_2'), [name]); assert.ok(!u.submodels[name].diagram.components.some((c) => c.type.startsWith('sub.')), 'sem ciclo');
    assert.deepEqual(u.submodels.buck, placed.submodels.buck, 'o outro buck não muda');
    const t = printEvlmModel({name: 't', netlist: {components: []}, submodels: u.submodels}).text;
    near(await current(MAIN('X = buck_2(p=b, n=c)\nY = outro(p=c, n=gnd)', t.slice(t.search(/^ {2}model /m), t.lastIndexOf('end')))), 10 / 100, part);
  }
  // a cópia com o nome original, e uma peça nova que se chama buck_2
  const plain = placeComponent({}, read(comp('buck', 40).trimEnd()), from), same = updateComponent({diagram: {components: [{type: subTypeName('buck')}]}, submodels: plain.submodels}, 'buck', read(comp('buck', 90).trimEnd().replaceAll('celula', 'buck_2')), from);
  assert.deepEqual([Object.keys(same.submodels).sort(), usedSubmodels(same.submodels, 'buck')], [['buck', 'buck_2'], ['buck_2']]);
  const other = read(`model buck\n${PORTS.replace('n = ', 'm = ')}netlist\nR1 = resistor(p=p, n=m, R=1)\nend\nend`);
  assert.deepEqual(updateComponent(root(placed.submodels), 'buck_2', other, from), {missing: ['n']});
  // igual a um submodelo que já está no circuito: vira uma cópia dele, sem tirar o outro
  const equal = updateComponent(root(placed.submodels), 'buck_2', read(`model buck\n${PORTS}netlist\nR1 = resistor(p=p, n=n, R=1)\nend\nend`), from);
  assert.deepEqual(Object.keys(equal.submodels).sort(), ['buck', 'buck_2', 'celula', 'outro']); assert.equal(equal.submodels.buck.provenance, undefined);
});

test('a biblioteca diz quando tem outra versão do que foi copiado', async () => {
  const catalog = createLibraryCatalog({store: createLibraryStore({indexedDB: null, BroadcastChannel: null})});
  await catalog.install(lib(comp('buck', 10)));
  const origin = {library: 'joana.conversores', component: 'buck', sha256: componentHash(catalog.entries[0].library.components[0].text)}, newer = (o) => catalog.newerThan(o, componentHash);
  assert.equal(newer(origin), null, 'igual');
  await catalog.install(lib(comp('buck', 10, '% nota\n')), {mode: 'replace'}); assert.equal(newer(origin), null, 'só um comentário');
  await catalog.install(lib(comp('buck', 12)), {mode: 'replace'}); assert.equal(newer(origin).component.name, 'buck');
  for (const o of [null, {}, {...origin, library: 'z.z'}, {...origin, component: 'boost'}, {...origin, sha256: ''}]) assert.equal(newer(o), null);
  assert.equal(catalog.newerThan(origin, () => ''), null, 'um componente que não se lê não é oferecido');
});

test('armazenamento: pede uma vez, depois de gravar, para o navegador não apagar; recusa ou erro não atrapalham', async () => {
  const later = (r, name, result) => { queueMicrotask(() => { r.result = result; r[name]?.(); }); return r; }, calm = () => new Promise((ok) => setTimeout(ok, 5));
  const db = {transaction: () => { const tx = {objectStore: () => ({get: () => later({}, 'onsuccess', undefined), put: () => setTimeout(() => tx.oncomplete()), getAll: () => later({}, 'onsuccess', [])})}; return tx; }};
  const warn = console.warn; console.warn = () => {};
  try {
    for (const [name, had, answer, expected] of [['pede', false, async () => false, 1], ['já protegido', true, async () => true, 0], ['erro', false, async () => { throw new Error('x'); }, 1]]) {
      let asked = 0;
      const s = createLibraryStore({indexedDB: {open: () => later({}, 'onsuccess', db)}, BroadcastChannel: null, storage: {persisted: async () => had, persist: () => { asked++; return answer(); }}});
      await s.list(); await calm(); assert.equal(asked, 0, `${name}: ler não pede`);
      await s.change('a.b', () => ({text: 'x'})); await s.change('a.c', () => ({text: 'x'})); await calm(); assert.equal(asked, expected, name);
    }
    let asked = 0;
    const memory = createLibraryStore({indexedDB: null, BroadcastChannel: null, storage: {persist: async () => { asked++; }}});
    await memory.change('a.b', () => ({text: 'x'})); await calm(); assert.equal(asked, 0, 'na memória não há o que proteger');
  } finally { console.warn = warn; }
});
