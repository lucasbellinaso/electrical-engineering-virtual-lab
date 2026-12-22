// Etapa U2: portas agrupadas identificadas no editor (Agrupar/Separar com `conductors`): ligação por nome, recusas com motivo, achatamento.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFastSimRegistry} from '../assets/js/fastsim/submodel.js';
import {toNetlist} from '../assets/js/fastsim/model.js';
import {fromJSON, createDocument, componentPorts, checkConnection, checkPortCompatibility, checkNetPorts} from '../assets/js/editor/document.js';
import {createCommandStack} from '../assets/js/editor/commands.js';
import {aggConductors, aggLines, isBundleBlock} from '../assets/js/editor/domains/fastsim.js';

const reg = createFastSimRegistry();
function build(comps, wires = []) {
  const cs = comps.map(([id, type, x, y, params = {}]) => {
    const d = reg.getType(type);
    return {id, type, domainId: d.domainId, position: {x, y}, rotation: 0, mirror: false, params: {...Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default])), ...params}};
  });
  const pos = (ref) => { const [c, p] = ref.split('.'), cc = cs.find((q) => q.id === c), pp = componentPorts(reg, cc).find((q) => q.id === p); return {x: cc.position.x + pp.offset.x, y: cc.position.y + pp.offset.y}; };
  const ws = wires.map(([a, b], i) => { const A = pos(a), B = pos(b), [ci, pi] = a.split('.'), [cj, pj] = b.split('.');
    return {id: `W${i + 1}`, from: {componentId: ci, portId: pi}, to: {componentId: cj, portId: pj}, vertices: A.x === B.x || A.y === B.y ? [] : [{x: A.x, y: B.y}]}; });
  return {format: 'eevl-editor-document', version: 4, domain: 'fastsim', components: cs, junctions: [], wires: ws, meta: {}, counters: {component: {}, wire: 0, junction: 0}};
}
const e = (c, p) => ({componentId: c, portId: p});
const dom = (type, params, id) => componentPorts(reg, {type, params}).find((p) => p.id === id);

test('bloco identificado: pino do feixe tem domínio b.e#<conjunto> e as linhas são elétricas', () => {
  const p = {n: 3, as: 'bundle', conductors: 'ABC'};
  assert.equal(aggConductors(p), 'ABC');
  assert.deepEqual(aggLines(p), ['e', 'e', 'e']);
  assert.equal(dom('mux', p, 'y').domain, 'b.e#ABC');
  assert.equal(dom('demux', {...p, conductors: 'ABC'}, 'u').domain, 'b.e#ABC');
  assert.equal(dom('mux', {n: 4, conductors: 'ABCN'}, 'y').domain, 'b.e#ABCN');
  assert.deepEqual(componentPorts(reg, {type: 'mux', params: p}).filter((q) => q.id !== 'y').map((q) => [q.id, q.kind, q.domain]), [['u1', 'electrical', 'electrical'], ['u2', 'electrical', 'electrical'], ['u3', 'electrical', 'electrical']]);
});

test('conductors ausente preserva o comportamento legado (vetor ou feixe anônimo)', () => {
  assert.equal(aggConductors({n: 3, conductors: ''}), null);
  assert.equal(aggConductors({n: 3}), null);
  assert.equal(isBundleBlock({n: 3, conductors: ''}), false);
  assert.equal(dom('mux', {n: 3, as: 'bundle', conductors: ''}, 'y').domain, 'b.sss');
  assert.equal(dom('mux', {n: 3, as: 'bundle', lines: 'eee'}, 'y').domain, 'b.eee');
});

test('conductors inválido ou de tamanho diferente de n é um erro explícito, nunca vira sinal em silêncio', () => {
  for (const c of ['ACB', 'CBA', 'AAB', 'ABX', 'abc', 'A B']) {
    assert.throws(() => aggConductors({n: 3, conductors: c}), /conjunto inválido/, c);
    assert.throws(() => componentPorts(reg, {type: 'mux', params: {n: 3, as: 'bundle', conductors: c}}), /conjunto inválido/, c);
  }
  assert.throws(() => aggConductors({n: 3, conductors: 'AB'}), /tem 2 condutores, mas n = 3/);
  assert.throws(() => aggConductors({n: 2, conductors: 'ABC'}), /tem 3 condutores, mas n = 2/);
  // carregar o arquivo e editar o parâmetro também recusam
  for (const c of ['ACB', 'AAB']) assert.throws(() => fromJSON(build([['B', 'mux', 0, 0, {n: 3, as: 'bundle', conductors: c}]]), reg), /conductors|inválido/, c);
  assert.throws(() => fromJSON(build([['B', 'mux', 0, 0, {n: 3, as: 'bundle', conductors: 'AB'}]]), reg), /tem 2 condutores/);
  const doc = createDocument({registry: reg, state: fromJSON(build([['B', 'mux', 0, 0, {n: 3, as: 'bundle', conductors: 'ABC'}]]), reg).state}), st = createCommandStack(doc);
  assert.throws(() => st.setParam('B', 'conductors', 'ACB'));
  assert.equal(doc.state.components[0].params.conductors, 'ABC');   // o valor anterior permanece
});

test('compatibilidade: igual liga; ABC×ABCN, ABC×AB e identificado×anônimo são recusados com o motivo', () => {
  const a = {kind: 'bundle', domain: 'b.e#ABC'};
  assert.ok(checkPortCompatibility(a, {...a}).ok);
  const r1 = checkPortCompatibility(a, {kind: 'bundle', domain: 'b.e#ABCN'});
  assert.deepEqual([r1.ok, r1.code], [false, 'bundle-mismatch']);
  assert.match(r1.reason, /ABC ≠ ABCN/);
  assert.match(r1.reason, /neutro/);
  const r2 = checkPortCompatibility(a, {kind: 'bundle', domain: 'b.e#AB'});
  assert.match(r2.reason, /ABC ≠ AB/);
  assert.match(r2.reason, /Selecione as fases/);
  const r3 = checkPortCompatibility(a, {kind: 'bundle', domain: 'b.eee'});
  assert.equal(r3.code, 'bundle-mismatch');
  assert.match(r3.reason, /anônimo/);
  assert.equal(checkPortCompatibility(a, {kind: 'electrical', domain: 'electrical'}).code, 'kind-mismatch');
  assert.equal(checkNetPorts([a, {kind: 'bundle', domain: 'b.e#ABCN'}]).code, 'bundle-mismatch');
  assert.ok(checkNetPorts([a, {...a}]).ok);
});

test('mensagem do feixe anônimo existente permanece (regressão)', () => {
  const r = checkPortCompatibility({kind: 'bundle', domain: 'b.eee'}, {kind: 'bundle', domain: 'b.eeee'});
  assert.equal(r.code, 'bundle-mismatch');
  assert.match(r.reason, /Feixes diferentes \(b\.eee ≠ b\.eeee\)/);
});

test('três fases pelo feixe identificado viram três redes simples e cada fase liga à de mesmo nome', () => {
  const d = build([
    ['R1', 'resistor', 0, 0], ['R2', 'resistor', 0, 100], ['R3', 'resistor', 0, 200],
    ['B', 'mux', 200, 0, {as: 'bundle', n: 3, conductors: 'ABC'}], ['U', 'demux', 400, 0, {as: 'bundle', n: 3, conductors: 'ABC'}],
    ['C1', 'capacitor', 600, 0], ['C2', 'capacitor', 600, 100], ['C3', 'capacitor', 600, 200]],
    [['R1.n', 'B.u1'], ['R2.n', 'B.u2'], ['R3.n', 'B.u3'], ['B.y', 'U.u'], ['U.y1', 'C1.p'], ['U.y2', 'C2.p'], ['U.y3', 'C3.p']]);
  const nl = toNetlist({diagram: fromJSON(d, reg).toJSON()}, reg), net = (id, p) => nl.components.find((c) => c.id === id).ports[p];
  assert.ok(!nl.components.some((c) => c.type === 'mux' || c.type === 'demux'));
  for (const i of [1, 2, 3]) assert.equal(net(`R${i}`, 'n'), net(`C${i}`, 'p'));
  assert.equal(new Set([1, 2, 3].map((i) => net(`R${i}`, 'n'))).size, 3);
});

test('o mesmo desenho com feixe identificado e anônimo gera netlists equivalentes (mesma estrutura de redes)', () => {
  const mk = (extra) => build([
    ['R1', 'resistor', 0, 0], ['R2', 'resistor', 0, 100], ['R3', 'resistor', 0, 200],
    ['B', 'mux', 200, 0, {n: 3, as: 'bundle', ...extra}], ['U', 'demux', 400, 0, {n: 3, as: 'bundle', ...extra}],
    ['C1', 'capacitor', 600, 0], ['C2', 'capacitor', 600, 100], ['C3', 'capacitor', 600, 200]],
    [['R1.n', 'B.u1'], ['R2.n', 'B.u2'], ['R3.n', 'B.u3'], ['B.y', 'U.u'], ['U.y1', 'C1.p'], ['U.y2', 'C2.p'], ['U.y3', 'C3.p']]);
  const shape = (d) => { const nl = toNetlist({diagram: fromJSON(d, reg).toJSON()}, reg), ids = new Map();
    return nl.components.map((c) => [c.id, c.type, Object.entries(c.ports).sort().map(([k, v]) => [k, ids.get(v) ?? (ids.set(v, ids.size), ids.get(v))])]); };
  assert.deepEqual(shape(mk({conductors: 'ABC'})), shape(mk({lines: 'eee'})));
});

test('o editor recusa ligar feixes de conjuntos diferentes e aceita iguais', () => {
  const d = build([
    ['B', 'mux', 0, 0, {n: 3, as: 'bundle', conductors: 'ABC'}], ['U', 'demux', 300, 0, {n: 3, as: 'bundle', conductors: 'ABC'}],
    ['N', 'demux', 300, 200, {n: 4, as: 'bundle', conductors: 'ABCN'}], ['L', 'demux', 300, 400, {n: 3, as: 'bundle', lines: 'eee'}],
    ['R1', 'resistor', -200, 0], ['R2', 'resistor', 600, 0], ['R3', 'resistor', 600, 200], ['R4', 'resistor', 600, 400]],
    [['R1.n', 'B.u1'], ['U.y1', 'R2.p'], ['N.y1', 'R3.p'], ['L.y1', 'R4.p']]);
  const st = fromJSON(d, reg).state, ck = (a, b) => checkConnection(st, reg, a, b);
  assert.ok(ck(e('B', 'y'), e('U', 'u')).ok);
  assert.equal(ck(e('B', 'y'), e('N', 'u')).code, 'bundle-mismatch');
  assert.equal(ck(e('B', 'y'), e('L', 'u')).code, 'bundle-mismatch');
  assert.equal(ck(e('B', 'y'), e('R1', 'p')).code, 'kind-mismatch');
});

test('um Agrupar/Separar sem fios adota o conjunto do feixe identificado ao ser ligado', () => {
  const d = build([['B', 'mux', 0, 0, {n: 4, as: 'bundle', conductors: 'ABCN'}], ['S', 'demux', 300, 0], ['R', 'resistor', 600, 0]]);
  const doc = createDocument({registry: reg, state: fromJSON(d, reg).state}), st = createCommandStack(doc), par = (id) => doc.state.components.find((c) => c.id === id).params;
  assert.ok(checkConnection(doc.state, reg, e('B', 'y'), e('S', 'u')).ok);
  st.addWire({from: e('B', 'y'), to: e('S', 'u')});
  assert.deepEqual([par('S').n, par('S').as, par('S').conductors], [4, 'bundle', 'ABCN']);
  assert.equal(dom('demux', par('S'), 'u').domain, 'b.e#ABCN');
  st.addWire({from: e('S', 'y4'), to: e('R', 'p')});
  assert.equal(doc.state.wires.length, 2);
});

test('bloco com conductors explícito preserva a configuração: nunca adota o feixe ligado, em qualquer ordem de ligação', () => {
  // tabela da revisão: ABC×ABCN, AB×BC, AN×AB (blocos ainda sem fios) permanecem como configurados e a ligação é recusada
  for (const [x, y] of [['ABC', 'ABCN'], ['ABCN', 'ABC'], ['AB', 'BC'], ['AN', 'AB']]) {
    for (const flip of [false, true]) {
      const d = build([['B', 'mux', 0, 0, {n: x.length, as: 'bundle', conductors: x}], ['S', 'demux', 300, 0, {n: y.length, as: 'bundle', conductors: y}]]);
      const doc = createDocument({registry: reg, state: fromJSON(d, reg).state}), st = createCommandStack(doc), par = (id) => doc.state.components.find((c) => c.id === id).params;
      const [a, b] = flip ? [e('S', 'u'), e('B', 'y')] : [e('B', 'y'), e('S', 'u')];
      const r = checkConnection(doc.state, reg, a, b);
      assert.deepEqual([x, y, r.ok, r.code], [x, y, false, 'bundle-mismatch']);
      assert.throws(() => st.addWire({from: a, to: b}));
      assert.deepEqual([par('B').conductors, par('B').n, par('S').conductors, par('S').n], [x, x.length, y, y.length]);
    }
  }
});

test('bloco novo (sem conductors) adota o conjunto do bloco explícito, em qualquer ordem; anônimo explícito não é alterado', () => {
  for (const flip of [false, true]) {
    const d = build([['B', 'mux', 0, 0, {n: 3, as: 'bundle', conductors: 'ABC'}], ['S', 'demux', 300, 0]]);
    const doc = createDocument({registry: reg, state: fromJSON(d, reg).state}), st = createCommandStack(doc), par = (id) => doc.state.components.find((c) => c.id === id).params;
    st.addWire(flip ? {from: e('S', 'u'), to: e('B', 'y')} : {from: e('B', 'y'), to: e('S', 'u')});
    assert.deepEqual([par('B').conductors, par('S').conductors, par('S').n, par('S').as], ['ABC', 'ABC', 3, 'bundle']);
  }
  // identificado explícito x anônimo já ligado a fios: recusa; nenhum dos dois muda
  const d = build([['B', 'mux', 0, 0, {n: 3, as: 'bundle', conductors: 'ABC'}], ['S', 'demux', 300, 0, {n: 3, as: 'bundle', lines: 'eee'}], ['R', 'resistor', 600, 0]], [['S.y1', 'R.p']]);
  const doc = createDocument({registry: reg, state: fromJSON(d, reg).state}), par = (id) => doc.state.components.find((c) => c.id === id).params;
  assert.equal(checkConnection(doc.state, reg, e('S', 'u'), e('B', 'y')).code, 'bundle-mismatch');
  assert.deepEqual([par('B').conductors, par('S').conductors, par('S').lines], ['ABC', '', 'eee']);
});

test('anônimo configurado explicitamente, mesmo sem fios, não vira identificado (nas duas direções); bloco novo adota', () => {
  for (const anon of [{as: 'bundle', lines: 'eee'}, {as: 'bundle'}, {lines: 'eee'}]) {
    for (const flip of [false, true]) {
      const d = build([['B', 'mux', 0, 0, {n: 3, as: 'bundle', conductors: 'ABC'}], ['S', 'demux', 300, 0, {n: 3, ...anon}]]);
      const doc = createDocument({registry: reg, state: fromJSON(d, reg).state}), st = createCommandStack(doc), par = (id) => doc.state.components.find((c) => c.id === id).params;
      const [a, b] = flip ? [e('S', 'u'), e('B', 'y')] : [e('B', 'y'), e('S', 'u')];
      const r = checkConnection(doc.state, reg, a, b);
      assert.deepEqual([r.ok, r.code], [false, 'bundle-mismatch'], JSON.stringify(anon) + flip);
      assert.throws(() => st.addWire({from: a, to: b}));
      assert.deepEqual([par('B').conductors, par('S').conductors, par('S').as, par('S').lines], ['ABC', '', anon.as ?? 'vector', anon.lines ?? '']);
    }
  }
  // bloco novo (vetor, sem linhas) adota nas duas direções
  for (const flip of [false, true]) {
    const d = build([['B', 'mux', 0, 0, {n: 3, as: 'bundle', conductors: 'ABC'}], ['S', 'demux', 300, 0]]);
    const doc = createDocument({registry: reg, state: fromJSON(d, reg).state}), st = createCommandStack(doc);
    st.addWire(flip ? {from: e('S', 'u'), to: e('B', 'y')} : {from: e('B', 'y'), to: e('S', 'u')});
    assert.equal(doc.state.components.find((c) => c.id === 'S').params.conductors, 'ABC');
  }
});

test('ida e volta JSON preserva conductors', () => {
  const d = build([['B', 'mux', 0, 0, {n: 3, as: 'bundle', conductors: 'ABC'}]]);
  const j = fromJSON(d, reg).toJSON();
  assert.equal(j.components[0].params.conductors, 'ABC');
  assert.equal(fromJSON(j, reg).toJSON().components[0].params.conductors, 'ABC');
});
