// Ordem das fases no texto EVLM: o bloco vai na seção `wires`, volta ao mesmo desenho e a rede do simulador é a mesma.
// (cabeçalho herdado de evlm-uni-roundtrip) O perfil (`view=uni`), as portas de grupo e os blocos que só existem no desenho (Agrupar, Separar e o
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

const problems = (v) => [...v.problems.syntax, ...v.problems.validation, ...v.problems.engine];
const draw3 = (order) => draw([
  [C('J', 'mux', {}, BUNDLE), 300, 100], [C('PO', 'phase_order', {}, {order}), 500, 100], [C('S', 'demux', {}, BUNDLE), 700, 100],
  ...['a', 'b', 'c'].flatMap((n, i) => [[C('RA' + n, 'resistor', {}, {R: '1'}), 100, 100 + 60 * i], [C('RB' + n, 'resistor', {}, {R: '1'}), 900, 100 + 60 * i]]),
  [C('G0', 'ground', {}), 1000, 500]],
  [['J.y', 'PO.u'], ['PO.y', 'S.u'], ...['a', 'b', 'c'].flatMap((n, i) => [[`RA${n}.n`, 'G0.p'], [`RB${n}.n`, 'G0.p'], [`RA${n}.p`, `J.u${i + 1}`], [`RB${n}.p`, `S.y${i + 1}`]])]);

test('a ordem das fases vai e volta pelo texto EVLM, com o mesmo desenho e as mesmas redes', () => {
  for (const order of ['ACB', 'BAC', 'BCA', 'CAB', 'CBA']) {
    const m = {format: 'eevl-fastsim-model', version: 1, name: 'po', diagram: draw3(order), simulation: SIM};
    const {text} = printEvlmModel(m);
    assert.match(text, /phase_order\(/);
    if (order !== 'ACB') assert.match(text, new RegExp(`order=\\W?${order}`), `${order} escrito no texto: ${text.split('\\n').find((l) => l.includes('phase_order'))}`);
    const v = evlmView(text);
    assert.deepEqual(problems(v), [], `${order}: o texto não tem problemas`);
    const po = v.model.diagram.components.find((c) => c.type === 'phase_order');
    assert.ok(po && po.params.order === order, `${order}: o bloco volta com a ordem`);
    assert.deepEqual(po.position, m.diagram.components.find((c) => c.id === 'PO').position);
    const want = toNetlist({diagram: m.diagram}, reg), got = toNetlist(v.model, reg);
    const same = (n) => { const first = new Map(); return n.components.filter((c) => c.type === 'resistor').map((c) => `${c.id}:${[c.ports.p, c.ports.n].map((x) => first.get(x) ?? (first.set(x, first.size), first.get(x))).join(',')}`).sort(); };
    assert.deepEqual(same(got), same(want), `${order}: mesmas redes depois da ida e volta`);
  }
});
test('a ordem das fases não é componente do simulador no texto compilado', () => {
  const v = evlmView(printEvlmModel({format: 'eevl-fastsim-model', version: 1, name: 'po', diagram: draw3('BCA'), simulation: SIM}).text);
  assert.ok(!toNetlist(v.model, reg).components.some((c) => c.type === 'phase_order'));
});
