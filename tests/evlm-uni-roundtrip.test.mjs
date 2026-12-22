// Etapa U5 (leitura): o texto EVLM de um desenho unifilar volta ao mesmo desenho. O perfil (`view=uni`), as portas de grupo e os blocos que só existem no desenho (Agrupar, Separar e o
// barramento, linhas da seção `wires`) são preservados; as edições do diagrama são escritas de volta no texto; e um texto sem desenho ganha um Separar onde um pino usa um condutor.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {runModel} from '../assets/js/fastsim/runner.js';
import {sameTopology} from '../assets/js/fastsim/text-model.js';
import {isVisualBlock} from '../assets/js/fastsim/visual-blocks.js';
import {componentPorts, computeNets, fromJSON} from '../assets/js/editor/document.js';
import {printEvlmModel} from '../assets/js/evlm/fastsim-print.js';
import {evlmView} from '../assets/js/evlm/fastsim-view.js';
import {createEvlmDocument} from '../assets/js/evlm/edit.js';
import {applyDiagram} from '../assets/js/evlm/fastsim-sync.js';
import {C, makeLoader} from './helpers/harness.mjs';

const reg = createFastSimRegistry(), dir = mkdtempSync(join(tmpdir(), 'eevl-uni-rt-')), loader = makeLoader(dir);
test.after(() => rmSync(dir, {recursive: true, force: true}));
const SIM = {tStop: 0.05, dt: 2e-5, decimation: 1};
const BUNDLE = {n: 3, as: 'bundle', conductors: 'ABC'};

/** Desenho na grade: `parts` = [componente, x, y]; `links` = ['A.p', 'B.q'] (um fio cada, com um vértice). */
function draw(parts, links) {
  const cs = parts.map(([p, x, y]) => { const d = reg.getType(p.type); return {id: p.id, type: p.type, domainId: d.domainId, position: {x, y}, rotation: 0, mirror: false,
    params: {...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...p.params}}; });
  const doc = {format: 'eevl-editor-document', version: 5, domain: 'fastsim', components: cs, junctions: [], wires: [], meta: {}, counters: {component: {}, wire: 0, junction: 0}};
  for (const [a, b] of links) wire(doc, a, b);
  return fromJSON(doc, reg).toJSON();
}
const at = (doc, ref) => { const [id, pin] = ref.split('.'), c = doc.components.find((q) => q.id === id), p = componentPorts(reg, c).find((q) => q.id === pin); assert.ok(p, ref); return {x: c.position.x + p.offset.x, y: c.position.y + p.offset.y}; };
const endpoint = (ref) => { const [componentId, portId] = ref.split('.'); return {componentId, portId}; };
function wire(doc, a, b) {
  const A = at(doc, a), B = at(doc, b), n = Math.max(0, ...doc.wires.map((w) => Number(w.id.slice(1)))) + 1;
  doc.wires.push({id: `W${n}`, from: endpoint(a), to: endpoint(b), vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]});
}
const meter = (k, y) => [[C(`VM${k}`, 'voltmeter', {}, {output: true}), 900, y], [C(`PR${k}`, 'probe', {}, {name: `v${k}`}), 1100, y]];
const base = () => draw([
  [C('VS', 'vsine3p', {}, {Vpk: '311', f: '60', view: 'uni'}), 40, 200], [C('G0', 'ground', {}), 200, 500],
  [C('BB', 'busbar', {}, {taps: 4, pitch: 60}), 300, 60],
  [C('RL', 'resistor3ph', {}, {input: 'element', R: '10', view: 'uni'}), 500, 700],
  [C('SX', 'demux', {}, BUNDLE), 700, 300], [C('SY', 'demux', {}, BUNDLE), 700, 900],
  ...meter('a', 100), ...meter('b', 400), ...meter('a2', 1000),
], [['VS.S', 'BB.T1'], ['VS.Sn', 'G0.p'], ['BB.T2', 'RL.P'], ['BB.T3', 'SX.u'], ['BB.T4', 'SY.u'], ['SX.y1', 'VMa.p'], ['SX.y2', 'VMb.p'], ['SY.y1', 'VMa2.p'],
  ['VMa.v', 'PRa.u'], ['VMb.v', 'PRb.u'], ['VMa2.v', 'PRa2.u']]);
const modelOf = (diagram) => ({format: 'eevl-fastsim-model', version: 1, name: 'uni', diagram, simulation: SIM});
const net = (m) => toNetlist({...m, netlist: undefined}, reg);
const byId = (list) => new Map(list.map((x) => [x.id, x]));
const place = (c) => [c.type, c.position.x, c.position.y, c.rotation, c.mirror];
const problems = (v) => [...v.problems.syntax, ...v.problems.validation, ...v.problems.engine];

/** O texto lido de novo tem o desenho: componentes no lugar, blocos com os parâmetros, e os mesmos fios. */
function sameDrawing(a, b, {names = true} = {}) {   // names: false = um fio novo leva no texto o primeiro nome livre
  const A = byId(a.components), B = byId(b.components);
  assert.deepEqual([...B.keys()].sort(), [...A.keys()].sort());
  for (const [id, c] of A) {
    assert.deepEqual(place(B.get(id)), place(c), id);
    assert.equal(B.get(id).params.view ?? 'conv', c.params.view ?? 'conv', `${id}: perfil`);
    if (isVisualBlock(c)) assert.deepEqual(B.get(id).params, c.params, `${id}: parâmetros`);
  }
  const wires = (d) => d.wires.map((w) => JSON.stringify([names ? w.id : '', w.from, w.to, w.vertices])).sort();
  assert.deepEqual(wires(b), wires(a));
}
/** Uma edição do diagrama escrita no texto; `loose`: ela deixa um pino solto, e o texto avisa. */
const edit = (change, {loose = false} = {}) => {
  const doc = createEvlmDocument(printEvlmModel(modelOf(base())).text);
  const edited = structuredClone(doc.view.model);
  change(edited.diagram);
  const r = applyDiagram(doc, edited, doc.viewRevision);
  if (!loose) assert.deepEqual(problems(doc.view), []);
  assert.ok(sameTopology(net(doc.view.model), net(edited)), 'mesmas ligações');
  return {doc, edited, r};
};

test('ida e volta: o texto guarda Agrupar, Separar e barramento, e o desenho volta igual', () => {
  const m = modelOf(base()), {text} = printEvlmModel(m);
  assert.match(text, /BB = busbar\(pitch=60, x=300, y=60\)/);
  assert.match(text, /SX = demux\(n=3, as=bundle, conductors='ABC', x=700, y=300\)/);
  const v = evlmView(text);
  assert.deepEqual(problems(v), []);
  assert.equal(v.canSimulate, true);
  sameDrawing(m.diagram, v.model.diagram);
  assert.equal(printEvlmModel({...v.model, name: 'uni'}).text, text, 'o texto impresso de novo é o mesmo');
});

test('dois Separar no mesmo barramento continuam separados: nenhum fio novo entre as fases A dos dois', () => {
  const v = evlmView(printEvlmModel(modelOf(base())).text), ends = v.model.diagram.wires.map((w) => [w.from.componentId, w.to.componentId].sort().join('-'));
  assert.ok(!ends.includes('VMa-VMa2') && !ends.includes('SX-SY'), ends.join(' '));
});

test('a simulação do texto lido é a do desenho', async () => {
  const m = modelOf(base()), v = evlmView(printEvlmModel(m).text);
  const a = (await runModel(m, {}, {loader})).signals, b = (await runModel(v.model, {}, {loader})).signals;
  for (const s of ['va', 'vb', 'va2']) {
    let peak = 0, err = 0; for (let i = 0; i < a[s].length; i++) { peak = Math.max(peak, Math.abs(a[s][i])); err = Math.max(err, Math.abs(a[s][i] - b[s][i])); }
    assert.ok(peak > 300 && a[s].length === b[s].length && err <= 1e-9 * peak, `${s}: erro ${err} (pico ${peak})`);
  }
});

const NODRAW = (lines, more = '') => `evlm 1\nmodel m\n  netlist\n${lines.map((l) => `    ${l}\n`).join('')}  end\n${more}  simulation = transient(tStop=0.05, dt=0.00002)\nend\n`;
const LINES = ["VS = vsine3p(S=bus, Sn=gnd, Vpk=311, f=60, view=uni)", "RL = resistor3ph(P=bus, R=10, view=uni)", 'RA = resistor(p=bus.A, n=gnd, R=5)', 'RC = resistor(p=bus.C, n=gnd, R=5)'];

test('texto sem desenho: o unifilar é desenhado, com um Separar para os pinos sobre um condutor', () => {
  const v = evlmView(NODRAW(LINES)), d = v.model.diagram;
  assert.deepEqual(problems(v).filter((p) => p.severity === 'error'), []);
  assert.ok(d, 'há diagrama');
  assert.deepEqual(d.components.filter((c) => c.params.view === 'uni').map((c) => c.id).sort(), ['RL', 'VS']);
  const sp = d.components.filter(isVisualBlock);
  assert.equal(sp.length, 1);
  assert.equal(sp[0].params.conductors, 'ABC');
  assert.ok(sameTopology(net(v.model), toNetlist({netlist: {components: evlmView(NODRAW(LINES), {merge: false}).model.netlist.components}}, reg)));
});

test('texto sem desenho e sem pino sobre condutor: nenhum bloco a mais', () => {
  const d = evlmView(NODRAW(LINES.slice(0, 2))).model.diagram;
  assert.equal(d.components.filter(isVisualBlock).length, 0);
  assert.equal(d.components.find((c) => c.id === 'VS').params.view, 'uni');
});

test('mudar um valor no texto sem desenho mantém o desenho; mudar o perfil redesenha', () => {
  const v = evlmView(NODRAW(LINES)), w = evlmView(NODRAW(LINES).replace('R=10', 'R=12'), {previous: v});
  assert.equal(w.mode, 'patched');
  assert.deepEqual(w.model.diagram.wires, v.model.diagram.wires);
  assert.equal(w.model.diagram.components.find((c) => c.id === 'RL').params.R, '12');
  const conv = NODRAW(LINES).replace('RL = resistor3ph(P=bus, R=10, view=uni)', 'RL = resistor3ph(a=bus.A, b=bus.B, c=bus.C, R=10)');
  const x = evlmView(conv, {previous: v});
  assert.equal(x.mode, 'relaid');
  assert.notEqual(x.model.diagram.components.find((c) => c.id === 'RL').params.view, 'uni');
  assert.ok(sameTopology(net(x.model), net(v.model)), 'é o mesmo circuito');
});

test('mover o Separar e o barramento escreve só as linhas deles e as dos fios', () => {
  const {doc, edited, r} = edit((d) => {
    for (const id of ['SX', 'BB']) d.components.find((c) => c.id === id).position.y -= 20;
    const ids = new Set(['SX', 'BB']);
    d.wires = d.wires.map((w) => { if (!ids.has(w.from.componentId) && !ids.has(w.to.componentId)) return w; const A = at(d, `${w.from.componentId}.${w.from.portId}`), B = at(d, `${w.to.componentId}.${w.to.portId}`); return {...w, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]}; });
  });
  assert.match(doc.text, /SX = demux\([^)]*y=280\)/);
  assert.match(doc.text, /BB = busbar\([^)]*y=40\)/);
  assert.ok(r.steps.every(([op, a]) => (op === 'setLine' && /^wire:(SX|BB)$/.test(a.key)) || op === 'setWire'), JSON.stringify(r.steps.map(([op]) => op)));
  sameDrawing(edited.diagram, doc.view.model.diagram, {names: false});
});

test('um medidor passado da fase A para a C: o pino leva o nome do condutor (bus.C)', () => {
  const {doc, edited} = edit((d) => { d.wires = d.wires.filter((w) => w.to.componentId !== 'VMa' || w.to.portId !== 'p'); wire(d, 'SX.y3', 'VMa.p'); });
  const bus = /VS = vsine3p\(S=(\w+)/.exec(doc.text)[1];
  assert.match(doc.text, new RegExp(`VMa = voltmeter\\(p=${bus}\\.C\\b`));
  sameDrawing(edited.diagram, doc.view.model.diagram, {names: false});
});

test('uma carga unifilar nova no barramento e um Separar novo: linhas em netlist e em wires', () => {
  const {doc, edited} = edit((d) => {
    const extra = draw([[C('RN', 'resistor3ph', {}, {input: 'element', R: '20', view: 'uni'}), 300, 1200], [C('SZ', 'demux', {}, BUNDLE), 500, 1200], [C('RZ', 'resistor', {}, {R: '7'}), 700, 1240]], []);
    d.components.push(...extra.components);
    wire(d, 'SY.u', 'RN.P'); wire(d, 'RN.P', 'SZ.u'); wire(d, 'SZ.y2', 'RZ.p'); wire(d, 'RZ.n', 'G0.p');
  });
  const bus = /VS = vsine3p\(S=(\w+)/.exec(doc.text)[1];
  assert.match(doc.text, new RegExp(`RN = resistor3ph\\(P=${bus}, [^\\n]*view=uni`));
  assert.doesNotMatch(/RN = .*/.exec(doc.text)[0], /\ba=/, 'só os pinos do perfil');
  assert.match(doc.text, new RegExp(`RZ = resistor\\(p=${bus}\\.B\\b`));
  assert.match(doc.text, /SZ = demux\(/);
  sameDrawing(edited.diagram, doc.view.model.diagram, {names: false});
});

test('tirar o Separar: a linha sai e o pino que estava na fase ganha uma rede própria', () => {
  const {doc, edited} = edit((d) => { d.components = d.components.filter((c) => c.id !== 'SY'); d.wires = d.wires.filter((w) => w.from.componentId !== 'SY' && w.to.componentId !== 'SY'); }, {loose: true});
  assert.doesNotMatch(doc.text, /SY/);
  assert.doesNotMatch(/VMa2 = .*/.exec(doc.text)[0], /p=\w+\.A/);
  assert.deepEqual(byId(edited.diagram.components).size, byId(doc.view.model.diagram.components).size);
});

test('a carga trocada para o perfil convencional: a linha é escrita com os pinos a, b, c', () => {
  const {doc} = edit((d) => {
    d.components.find((c) => c.id === 'RL').params.view = 'conv';
    d.wires = d.wires.filter((w) => w.to.componentId !== 'RL');
    for (const [y, p] of [['y1', 'a'], ['y2', 'b'], ['y3', 'c']]) wire(d, `SY.${y}`, `RL.${p}`);
  });
  const bus = /VS = vsine3p\(S=(\w+)/.exec(doc.text)[1];
  assert.match(doc.text, new RegExp(`RL = resistor3ph\\(a=${bus}\\.A, b=${bus}\\.B, c=${bus}\\.C`));
});

test('dois barramentos ligados por uma fase só: recusado com o motivo, e o texto fica como estava', () => {
  const doc = createEvlmDocument(printEvlmModel(modelOf(base())).text), before = doc.text, edited = structuredClone(doc.view.model), d = edited.diagram;
  d.components.push(...draw([[C('R2', 'resistor3ph', {}, {input: 'element', R: '20', view: 'uni'}), 300, 1200], [C('SZ', 'demux', {}, BUNDLE), 500, 1200]], []).components);
  wire(d, 'R2.P', 'SZ.u'); wire(d, 'SY.y1', 'SZ.y1');
  assert.throws(() => applyDiagram(doc, edited, doc.viewRevision), /Separar/);
  assert.equal(doc.text, before);
});

test('ligação mudada à mão no texto: o desenho guardado fica, e só a rede mudada é refeita', () => {
  const {text} = printEvlmModel(modelOf(base())), bus = /VS = vsine3p\(S=(\w+)/.exec(text)[1];
  const v = evlmView(text.replace(new RegExp(`(VMa = voltmeter\\(p=${bus})\\.A`), '$1.C')), d = v.model.diagram, was = base();
  assert.ok(d);
  for (const id of ['BB', 'SX', 'SY', 'VS', 'RL']) assert.deepEqual(place(d.components.find((c) => c.id === id)), place(was.components.find((c) => c.id === id)), id);
  assert.equal(d.components.filter(isVisualBlock).length, 3, 'o pino livre do Separar que já existe é usado');
  const refs = computeNets(fromJSON(d, reg).state, reg).map((n) => n.ports.map((p) => `${p.componentId}.${p.portId}`)).find((l) => l.includes('VMa.p'));
  assert.ok(refs.includes('SX.y3') && !refs.includes('SX.y1'), refs.join(' '));
  assert.ok(d.wires.some((x) => x.from.componentId === 'BB' && x.to.componentId === 'RL'), 'o fio do barramento à carga ficou');
});

test('componente acrescentado à mão no barramento: um fio até uma derivação da barra, e a rede é uma só', () => {
  const {text} = printEvlmModel(modelOf(base())), bus = /VS = vsine3p\(S=(\w+)/.exec(text)[1];
  const v = evlmView(text.replace('  end\n', `    RN = resistor3ph(P=${bus}, R=30, view=uni)\n  end\n`)), d = v.model.diagram;
  assert.deepEqual(problems(v).filter((p) => p.severity === 'error'), []);
  assert.equal(d.components.find((c) => c.id === 'RN').params.view, 'uni');
  assert.deepEqual(d.components.filter(isVisualBlock).map((c) => c.id).sort(), ['BB', 'SX', 'SY']);
  const rn = d.wires.filter((w) => w.from.componentId === 'RN' || w.to.componentId === 'RN');
  assert.equal(rn.length, 1);
});

test('Agrupar e Separar entre pinos convencionais (feixe sem porta de grupo) também voltam do texto', () => {
  const d = draw([[C('V1', 'vdc', {}, {}), 40, 100], [C('V2', 'vdc', {}, {}), 40, 300], [C('J1', 'mux', {}, {n: 2, as: 'bundle', conductors: 'AB'}), 300, 100], [C('S1', 'demux', {}, {n: 2, as: 'bundle', conductors: 'AB'}), 600, 100],
    [C('R1', 'resistor', {}, {}), 800, 80], [C('R2', 'resistor', {}, {}), 800, 300], [C('G0', 'ground', {}), 400, 600]], [['V1.p', 'J1.u1'], ['V2.p', 'J1.u2'], ['J1.y', 'S1.u'], ['S1.y1', 'R1.p'], ['S1.y2', 'R2.p'], ['V1.n', 'G0.p'], ['V2.n', 'G0.p'], ['R1.n', 'G0.p'], ['R2.n', 'G0.p']]);
  const m = modelOf(d), v = evlmView(printEvlmModel(m).text);
  assert.deepEqual(problems(v).filter((p) => p.severity === 'error'), []);
  sameDrawing(d, v.model.diagram);
  assert.ok(sameTopology(net(m), net(v.model)));
});

test('dentro de um submodelo: o desenho unifilar também volta do texto', () => {
  const sub = {name: 'rede', parameters: {}, diagram: base()}, text = printEvlmModel({...modelOf(draw([[C('R9', 'resistor', {}), 100, 100]], [])), submodels: {rede: sub}}).text;
  const v = evlmView(text);
  assert.ok(v.model.submodels.rede.diagram, text);
  sameDrawing(sub.diagram, v.model.submodels.rede.diagram);
});
