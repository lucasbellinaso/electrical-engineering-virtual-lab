import test from 'node:test';
import assert from 'node:assert/strict';
import {pinAnchorOf, probesCurrent, currentArrowGeometry} from '../experiments/fast-sim/probe-layer.js';
import {measureArrowGeometry, fastsimSymbolRenderer} from '../assets/js/editor/domains/fastsim-view.js';
import {createRegistry} from '../assets/js/editor/document.js';
import {fastsimDomain} from '../assets/js/editor/domains/fastsim.js';

const docOf = (wires, pts) => ({state: {wires}, wirePoints: (id) => pts[id]});

test('Sonda de corrente: a seta aponta para dentro do componente, nos dois extremos do fio', () => {
  // fio W1 sai do pino R1.p (em 100,50) e vai para a esquerda (em 40,50): a corrente entra pelo pino, ou seja, para a direita
  const fromEnd = docOf([{id: 'W1', from: {componentId: 'R1', portId: 'p'}, to: {componentId: 'V1', portId: 'p'}}], {W1: [{x: 100, y: 50}, {x: 40, y: 50}]});
  const a = pinAnchorOf('R1.p', fromEnd);
  assert.deepEqual([a.x, a.y, a.dx, a.dy, a.room], [100, 50, 1, 0, 60]);
  const g = currentArrowGeometry(a);
  assert.ok(g.tip.x < a.x && g.tip.x > g.tail.x, 'ponta perto do pino, cauda para trás');
  assert.equal(g.tip.y, 50);
  // fio terminando no pino por baixo (vertical): a corrente entra subindo (dy = -1)
  const toEnd = docOf([{id: 'W2', from: {componentId: 'V1', portId: 'p'}, to: {componentId: 'R1', portId: 'n'}}], {W2: [{x: 10, y: 90}, {x: 10, y: 30}]});
  const b = pinAnchorOf('R1.n', toEnd);
  assert.deepEqual([b.dx, b.dy], [0, -1]);
  assert.ok(currentArrowGeometry(b).tip.y > b.y - 0.001 - 30 && currentArrowGeometry(b).tail.y > currentArrowGeometry(b).tip.y);
});
test('Sonda de corrente: só variável i desenha a seta; fio curto encurta ou omite', () => {
  assert.equal(probesCurrent({vars: ['v', 'i']}), true);
  assert.equal(probesCurrent({vars: ['v']}), false);
  assert.equal(probesCurrent({name: 'P1'}), false);
  assert.equal(currentArrowGeometry(null), null);
  assert.equal(currentArrowGeometry({x: 0, y: 0, dx: 1, dy: 0, room: 6}), null);
  const s = currentArrowGeometry({x: 0, y: 0, dx: 1, dy: 0, room: 16});
  assert.ok(s && Math.hypot(s.tip.x - s.tail.x, s.tip.y - s.tail.y) > 5);
});

test('measure i: a seta de sentido vai do primeiro ao segundo terminal e gira com o componente', () => {
  const g = measureArrowGeometry([{offset: {x: 0, y: 20}}, {offset: {x: 60, y: 20}}]);
  assert.deepEqual([g.dir.x, g.dir.y], [1, 0]);
  assert.ok(g.tip.y < 20, 'fica acima do corpo');
  assert.ok(g.tip.x > g.tail.x);
  const v = measureArrowGeometry([{offset: {x: 20, y: 0}}, {offset: {x: 20, y: 60}}]);
  assert.deepEqual([v.dir.x, v.dir.y], [0, 1]);
  assert.equal(measureArrowGeometry([{offset: {x: 0, y: 0}}]), null);
});

const fake = {createElementNS: (_ns, tag) => ({tag, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = String(v); }, appendChild(c) { this.children.push(c); return c; }, set textContent(v) { this.text = v; }})};
const nodes = (n) => [n, ...(n.children ?? []).flatMap(nodes)];
test('resistor com measure: a seta só aparece quando se mede corrente', () => {
  const d = createRegistry([fastsimDomain]).getType('resistor');
  const params = Object.fromEntries(Object.entries(d.params).map(([k, v]) => [k, v.default]));
  const has = (measure) => nodes(fastsimSymbolRenderer({id: 'R1', type: 'resistor', params: {...params, measure}, position: {x: 0, y: 0}, rotation: 0}, {document: fake}).node).some((n) => /fs-measure-arrow/.test(n.attrs?.class ?? ''));
  assert.equal(has(''), false);
  assert.equal(has('v'), false);
  assert.equal(has('i'), true);
  assert.equal(has('vi'), true);
});
