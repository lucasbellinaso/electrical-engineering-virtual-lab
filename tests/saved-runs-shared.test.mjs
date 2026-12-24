// Comparar com as execuções salvas das outras abas (assets/js/ui/saved-runs-shared.js, doc-tabs.js peekStates): somente leitura, rótulo com a aba,
// nomes repetidos, aba de origem fechada.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createSavedRuns} from '../assets/js/ui/saved-runs.js';
import {createSharedRunsView, FOREIGN_STRIDE, TAB_LABEL_MAX} from '../assets/js/ui/saved-runs-shared.js';

const run = (v) => ({series: [{label: 'M.speed', x: [0, 1], y: [v, v]}], workspace: [], params: {}});
const store = (...names) => { const s = createSavedRuns(); for (const n of names) s.save(run(1), n); return s; };

test('soma as execuções da aba às das outras, com o nome da aba no rótulo, e ids negativos únicos', () => {
  const own = store('Run 1'), other = store('Run 1', 'Run 2');
  const v = createSharedRunsView(own, () => [{id: 7, name: 'EMT.evlm', state: other.exportState()}]);
  const l = v.list();
  assert.deepEqual(l.map((r) => r.name), ['Run 1', 'Run 1 (EMT.evlm)', 'Run 2 (EMT.evlm)']);
  assert.deepEqual(l.map((r) => !!r.foreign), [false, true, true]);
  assert.deepEqual(l.slice(1).map((r) => r.id), [-(7 * FOREIGN_STRIDE + 1), -(7 * FOREIGN_STRIDE + 2)]);
  assert.equal(v.get(l[1].id).name, 'Run 1 (EMT.evlm)'); assert.equal(v.get(l[0].id).id, own.list()[0].id); assert.equal(v.get(-5), null);
  assert.equal(v.foreignCount(), 2);
});

test('é só leitura: nada do repositório da outra aba muda e a visão não tem como alterá-lo', () => {
  const other = store('Run 1'), before = JSON.stringify(other.exportState().runs.map((r) => [r.id, r.name]));
  const v = createSharedRunsView(store(), () => [{id: 2, name: 'B', state: other.exportState()}]);
  v.list(); v.get(v.list()[0].id);
  assert.equal(JSON.stringify(other.exportState().runs.map((r) => [r.id, r.name])), before);
  for (const m of ['remove', 'rename', 'save', 'clear', 'setReference']) assert.equal(v[m], undefined, m);
});

test('nomes repetidos: duas abas que começam igual e duas execuções com o mesmo nome continuam distintas', () => {
  const a = store('Run 1'), b = store('Run 1'), c = createSavedRuns(); c.save(run(1), 'x'); c.save(run(2), 'x');
  const long = 'Máquina síncrona, rede forte e falta: EMT', long2 = 'Máquina síncrona, rede forte e falta: RMS';
  const v = createSharedRunsView(store(), () => [{id: 1, name: long, state: a.exportState()}, {id: 2, name: long2, state: b.exportState()}, {id: 3, name: 'T', state: c.exportState()}]);
  const names = v.list().map((r) => r.name);
  assert.equal(new Set(names).size, names.length, names.join(' | '));
  assert.ok(names.every((n) => n.length <= 'x (T) #2'.length + TAB_LABEL_MAX + 12));
  assert.deepEqual(names.slice(-2), ['x (T)', 'x (T) #2']);
});

test('aba de origem fechada: as execuções dela somem da visão; a aba ativa só vê as outras', () => {
  let tabs = [{id: 1, name: 'A', state: store('Run 1').exportState()}, {id: 2, name: 'B', state: store('Run 1').exportState()}];
  const v = createSharedRunsView(store(), () => tabs);
  assert.equal(v.list().length, 2);
  tabs = tabs.filter((t) => t.id !== 1);
  assert.deepEqual(v.list().map((r) => r.tab), ['B']);
  tabs = []; assert.equal(v.list().length, 0);
});
