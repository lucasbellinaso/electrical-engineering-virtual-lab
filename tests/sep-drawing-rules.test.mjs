// Regras de desenho do unifilar da região SEP (assets/js/editor/sep-drawing-rules.js, docs/SEP-DESENHO-UNIFILAR.md):
// casos pequenos que mostram cada regra e todos os exemplos com região SEP (desenho guardado) sem nenhuma violação obrigatória.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {fromJSON} from '../assets/js/editor/document.js';
import {boxOf} from '../assets/js/editor/auto-layout.js';
import {getSpec} from '../assets/js/editor/domains/fastsim.js';
import {mergeTextIntoModel} from '../assets/js/fastsim/text-model.js';
import {createFastSimRegistry, getSubSpec} from '../assets/js/fastsim/submodel.js';
import {analyzeSepDrawing, sepViolations} from '../assets/js/editor/sep-drawing-rules.js';
import {parseExample, EXAMPLES_DIR} from './helpers/fastsim-examples.mjs';

const reg = createFastSimRegistry();
const sizeOf = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return {W: s.W, H: s.H}; };
const bodyOf = (c) => { const b = boxOf(c, sizeOf(c)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; };
const comp = (id, type, x, y, params = {}, o = {}) => ({id, type, domainId: 'fastsim', position: {x, y}, rotation: 0, mirror: false, ...o,
  params: {...Object.fromEntries(Object.entries(reg.getType(type).params).map(([k, p]) => [k, p.default])), ...params}});
const doc = (components, wires, junctions = []) => fromJSON({format: 'eevl-editor-document', version: 4, domain: 'fastsim', components, junctions, wires, meta: {}, counters: {component: {}, wire: 0, junction: 0}}, reg).state;
const w = (id, a, b, vertices = []) => ({id, from: {componentId: a.split('.')[0], portId: a.split('.')[1]}, to: {componentId: b.split('.')[0], portId: b.split('.')[1]}, vertices});
const check = (state) => analyzeSepDrawing(state, reg, {bodyOf});
const bar = (id, x, y, taps = 2) => comp(id, 'busbar', x, y, {length: 40 + 110 * (Math.ceil(taps / 2) - 1), conductors: 'ABC'}, {rotation: 90});
const tap = (n) => `U${(20 + 110 * ((n - 1) >> 1)) / 10}${n % 2 ? 't' : 'b'}`;   // Tn da forma antiga (passo 110) -> pino da barra no mesmo ponto
const uni = {view: 'uni'};

test('R1: um fio que passa por dentro do transformador (o caso do TR6_10) é violação; o desvio não é', () => {
  const tr = comp('TR', 'transformer3ph', 300, 200, uni);               // corpo 120 x 100
  const base = [bar('BA', 100, 100), bar('BB', 600, 100), tr, bar('BC', 300, 400)];
  const through = doc(base, [w('W1', 'BA.' + tap(1), 'BC.' + tap(1), [{x: 360, y: 120}, {x: 360, y: 440}])]);   // vertical por x = 360, dentro de 300..420
  assert.deepEqual(check(through).symbolThrough.map((x) => x.component), ['TR']);
  const around = doc(base, [w('W1', 'BA.' + tap(1), 'BC.' + tap(1), [{x: 250, y: 120}, {x: 250, y: 440}])]);
  assert.equal(check(around).symbolThrough.length, 0);
});

test('R2: fio não corre ao longo nem atravessa a barra a que não está ligado; ligar na derivação é o normal', () => {
  const comps = [bar('BA', 100, 100), bar('BB', 400, 100), bar('BC', 700, 100)];
  assert.equal(check(doc(comps, [w('W1', 'BA.' + tap(1), 'BB.' + tap(2))])).barThrough.length, 0);
  const across = check(doc(comps, [w('W1', 'BA.' + tap(1), 'BC.' + tap(2), [{x: 150, y: 120}, {x: 150, y: 130}, {x: 660, y: 130}])]));   // y = 130 corta BB (x 360..400, y 100..140)
  assert.deepEqual(across.barThrough.map((x) => x.component), ['BB']);
});

test('R4: cruzar fio não liga e é permitido; junção ou dois fios num pino de fases não são', () => {
  const comps = [bar('BA', 100, 100, 4), bar('BB', 500, 100, 4)];
  const crossing = doc(comps, [w('W1', 'BA.' + tap(1), 'BB.' + tap(2)), w('W2', 'BA.' + tap(3), 'BB.' + tap(4), [{x: 200, y: 210}, {x: 300, y: 210}, {x: 300, y: 100}, {x: 400, y: 100}, {x: 400, y: 210}])]);
  const a = check(crossing);
  assert.equal(a.junctions.length + a.sharedPins.length, 0);
  const shared = check(doc([comp('L1', 'line', 300, 100, {...uni, lineModel: 'impedance'}), ...comps], [w('W1', 'L1.P', 'BA.' + tap(1)), w('W2', 'L1.P', 'BB.' + tap(2))]));
  assert.deepEqual(shared.sharedPins.map((x) => x.pin), ['L1.P']);
  const junction = check(doc(comps, [w('W1', 'BA.' + tap(1), 'BB.' + tap(2))].map((x) => ({...x, to: {junctionId: 'J1'}})).concat([{id: 'W2', from: {junctionId: 'J1'}, to: {componentId: 'BB', portId: tap(2)}, vertices: []}]), [{id: 'J1', position: {x: 300, y: 120}}]));
  assert.equal(junction.junctions.length, 1);
});

test('exemplos com região SEP: nenhuma regra obrigatória violada no desenho guardado; cruzamentos e dobras só diminuem', () => {
  // teto dos itens só contados (não obrigatórios) por exemplo: cruzamentos entre redes diferentes (permitidos, a 90°, sem ponto) e fios em U
  const SOFT = {'ieee30-gd-faltas.evlm': {crossings: 16, uTurns: 8}, 'inverter-pll-pq.evlm': {crossings: 2, uTurns: 2}};
  let seen = 0;
  for (const f of readdirSync(EXAMPLES_DIR, {withFileTypes: true}).filter((e) => e.isFile() && e.name.endsWith('.evlm')).map((e) => e.name)) {
    if (!readFileSync(new URL(f, EXAMPLES_DIR), 'utf8').includes('sep_region(')) continue;
    seen++;
    const parsed = parseExample(f), merged = mergeTextIntoModel(null, parsed), r = createFastSimRegistry(merged.model.submodels ?? {}), d = merged.model.diagram;
    assert.deepEqual([merged.mode, merged.layout.placed, merged.layout.netsRouted], ['generated', 0, 0], `${f}: o desenho guardado vale como está`);
    const state = fromJSON({...d, components: d.components.filter((c) => c.type !== 'sep_region' && c.type !== 'note')}, r).state;
    const so = (c) => { const s = getSpec(c.type, c.params) ?? getSubSpec(c.type); return {W: s.W, H: s.H}; };
    const a = analyzeSepDrawing(state, r, {bodyOf: (c) => { const b = boxOf(c, so(c)); return {x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0}; }});
    assert.deepEqual(sepViolations(a), {}, f);
    const soft = SOFT[f] ?? {};
    assert.ok(a.crossings <= (soft.crossings ?? 0), `${f}: cruzamentos ${a.crossings}`);
    assert.ok(a.uTurns.length <= (soft.uTurns ?? 0), `${f}: fios em U ${a.uTurns.length}`);
  }
  assert.ok(seen >= 7, `exemplos com região SEP: ${seen}`);
});

test('ligação só em barra: SWER e regulador de tensão têm barra onde antes dois fios dividiam um pino', () => {
  for (const f of ['swer-line.evlm', 'voltage-regulator.evlm']) assert.match(readFileSync(new URL(f, EXAMPLES_DIR), 'utf8'), /BB1 = busbar\(/, f);
});

test('members: uma junção de potência em outra região não é violação da região analisada (fronteira: a rede pertence à região se algum fio termina num membro)', () => {
  const comps = [bar('BA', 100, 100), bar('BB', 400, 100), bar('BC', 100, 600), bar('BD', 400, 600)];
  const viaJ = (id, a, b, j) => [{...w(id + 'a', a, b), to: {junctionId: j}}, {id: id + 'b', from: {junctionId: j}, to: {componentId: b.split('.')[0], portId: b.split('.')[1]}, vertices: []}];
  const state = doc(comps, [w('W1', 'BA.' + tap(1), 'BB.' + tap(1)), ...viaJ('X', 'BC.' + tap(1), 'BD.' + tap(1), 'J1')], [{id: 'J1', position: {x: 300, y: 640}}]);
  const all = analyzeSepDrawing(state, reg, {bodyOf}), onlyA = analyzeSepDrawing(state, reg, {bodyOf, members: new Set(['BA', 'BB'])}), onlyB = analyzeSepDrawing(state, reg, {bodyOf, members: new Set(['BC', 'BD'])});
  assert.equal(all.junctions.length, 1);
  assert.equal(onlyA.junctions.length, 0);
  assert.equal(onlyB.junctions.length, 1);
});

test('members: sobreposição só entre símbolos de fora da região não a invalida', () => {
  const state = doc([bar('BA', 100, 100), bar('BB', 400, 100), comp('L1', 'line', 100, 600, {...uni, lineModel: 'impedance'}), comp('L2', 'line', 110, 610, {...uni, lineModel: 'impedance'})], []);
  const all = analyzeSepDrawing(state, reg, {bodyOf}), onlyA = analyzeSepDrawing(state, reg, {bodyOf, members: new Set(['BA', 'BB'])}), onlyL = analyzeSepDrawing(state, reg, {bodyOf, members: new Set(['L1'])});
  assert.equal(all.bodyOverlaps.length, 1);
  assert.equal(onlyA.bodyOverlaps.length, 0);
  assert.equal(onlyL.bodyOverlaps.length, 1);
});

test('R5: fios com extremo comum só podem se tocar no extremo; trecho comum é sobreposição', () => {
  const comps = [bar('BA', 100, 100, 4), bar('BB', 500, 100, 4)];   // BA.T1 em (80,120), BB.T2 em (480,120), BB.T4 em (480,230) (os pinos ficam no eixo da barra)
  const two = (v2) => doc(comps, [w('W1', 'BA.' + tap(1), 'BB.' + tap(2)), w('W2', 'BA.' + tap(1), 'BB.' + tap(4), v2)]);
  const same = check(two([{x: 300, y: 120}, {x: 300, y: 230}]));   // corre junto com W1 de x = 80 a 300
  assert.ok(same.overlaps.length >= 1);
  const apart = check(two([{x: 80, y: 70}, {x: 380, y: 70}, {x: 380, y: 230}]));   // sai por outro lado: só o contato no pino
  assert.equal(apart.overlaps.length + apart.touches.length, 0);
});
