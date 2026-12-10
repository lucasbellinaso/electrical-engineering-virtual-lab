// Sincronização de figuras entre página, host e runtime: restaurar num Worker novo (Stop), close(n) pela aba e desfazer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import * as runtime from '../assets/js/script/runtime/runtime.js';
import * as support from '../assets/js/script/translate/support.js';
import { takeOutput, takeWarnings } from '../assets/js/script/runtime/io.js';
import { FIGURE_LIMITS, currentFigureId } from '../assets/js/script/runtime/figures.js';
import { createSession } from '../assets/js/script/exec/host.js';

const rt = Object.freeze({ ...runtime, ...support });

/** Executa um trecho no runtime atual (sem reset das figuras), como a linha de comando do EEVL Scripts. */
async function exec(src) {
  const r = translate(src, { mode: 'fast', validate: true });
  assert.ok(r.ok, JSON.stringify(r.errors));
  const mod = await import(`data:text/javascript,${encodeURIComponent(r.code)}`);
  const env = Object.create(null);
  mod.main(rt, env, { env, decls: Object.create(null), write() {}, display() {}, publish() {} });
  takeOutput(); takeWarnings();
}
const ids = () => runtime.snapshotFigures().map((s) => s.id);
const traces = (id) => runtime.snapshotFigures().find((s) => s.id === id).axes.flatMap((a) => a.traces).length;

test('restoreFigures: o Worker novo recebe as especificações e a figura atual; sem ops para a página', async () => {
  runtime.resetFigures(); runtime.takeFigureOps();
  await exec("figure(1); plot([1 2 3]); figure(2); plot([3 2 1]); hold('on'); plot([1 1 1]);");
  const before = runtime.snapshotFigures();
  runtime.takeFigureOps();
  // "Stop": estado do Worker novo, vazio, recebe o que a página mostra.
  runtime.resetFigures(); runtime.takeFigureOps();
  assert.equal(runtime.restoreFigures(before, 2), 2);
  assert.deepEqual(runtime.snapshotFigures(), before);
  assert.equal(currentFigureId(), 2);
  assert.equal(runtime.takeFigureOps(), null);
});

test('depois de restaurar, hold on + plot acrescenta (não apaga) e figure() escolhe o número livre', async () => {
  const before = runtime.snapshotFigures();
  assert.equal(traces(2), 2);
  await exec("figure(2); hold('on'); plot([5 5 5]);");
  assert.equal(traces(2), 3, 'hold on acrescenta na figura restaurada');
  await exec('figure(); plot(1:3);');
  assert.deepEqual(ids(), [1, 2, 3], 'figure() usa o próximo número livre');
  runtime.restoreFigures(before, 1);
  await exec('figure(); plot(1:3);');
  assert.deepEqual(ids(), [1, 2, 3]);
});

test('sem hold, plot na figura restaurada substitui o conteúdo (como no MATLAB)', async () => {
  runtime.restoreFigures([{ id: 1, sgtitle: '', current: 0, axes: runtime.snapshotFigures()[0].axes }], 1);
  const n = traces(1);
  assert.ok(n >= 1);
  await exec('plot([9 9 9]);');
  assert.equal(traces(1), 1);
});

test('restoreFigures: ignora entradas inválidas, respeita o limite e a atual ausente cai na maior', () => {
  const mk = (id) => ({ id, sgtitle: '', current: 0, axes: [{ cell: { m: 1, n: 1, r0: 0, c0: 0, r1: 0, c1: 0 }, traces: [] }] });
  const list = [mk(3), mk(1), { id: 0, axes: [] }, null, { id: 5 }, mk(1)];
  assert.equal(runtime.restoreFigures(list, 99), 2);
  assert.deepEqual(ids(), [1, 3]);
  assert.equal(currentFigureId(), 3);
  const many = Array.from({ length: FIGURE_LIMITS.maxFigures + 5 }, (_, i) => mk(i + 1));
  assert.equal(runtime.restoreFigures(many, 1), FIGURE_LIMITS.maxFigures);
  assert.equal(runtime.restoreFigures([], 4), 0);
  assert.equal(currentFigureId(), 0);
});

test('dropFigures = close(n) vindo da aba: apaga em silêncio; o plot seguinte cria figura nova vazia', async () => {
  runtime.resetFigures(); runtime.takeFigureOps();
  await exec("figure(1); plot([1 2]); figure(2); plot([2 1]); figure(3); plot([0 0]);");
  runtime.takeFigureOps();
  assert.equal(runtime.dropFigures([3]), 1);
  assert.deepEqual(ids(), [1, 2]);
  assert.equal(currentFigureId(), 2, 'a atual passa à de maior número restante');
  assert.equal(runtime.takeFigureOps(), null, 'a página já sabe');
  assert.equal(runtime.dropFigures([3, 7]), 0);
  assert.equal(runtime.dropFigures([1, 2]), 2);
  assert.equal(currentFigureId(), 0);
  await exec('plot([4 4]);');
  assert.deepEqual(ids(), [1], 'figura nova, número livre mais baixo');
  assert.equal(traces(1), 1);
  assert.equal(runtime.dropFigures('all'), 1);
  assert.deepEqual(ids(), []);
});

test('adoptFigure (desfazer): só devolve se o número está livre; torna a figura atual', async () => {
  runtime.resetFigures(); runtime.takeFigureOps();
  await exec('figure(2); plot([1 2 3]);');
  const spec = runtime.snapshotFigures()[0];
  runtime.dropFigures([2]);
  assert.equal(runtime.adoptFigure(spec), true);
  assert.deepEqual(runtime.snapshotFigures(), [spec]);
  assert.equal(currentFigureId(), 2);
  assert.equal(runtime.adoptFigure(spec), false, 'número ocupado');
  assert.equal(runtime.adoptFigure({ id: 'x', axes: [] }), false);
});

// ---- host ----------------------------------------------------------------------------------------------
class FakeWorker {
  constructor() { this.sent = []; this.terminated = false; FakeWorker.all.push(this); }
  postMessage(m) { this.sent.push(m); }
  terminate() { this.terminated = true; }
  say(m) { if (this.onmessage) this.onmessage({ data: m }); }
}
FakeWorker.all = [];
const spec = (id) => ({ id, sgtitle: '', current: 0, axes: [{ traces: [] }] });
function newSession() {
  FakeWorker.all = [];
  const got = [];
  const s = createSession({ workerUrl: 'http://x/runtime-worker.js', onMessage: (m) => got.push(m), createWorker: () => new FakeWorker() });
  FakeWorker.all[0].say({ type: 'ready' });
  return { s, got, w: () => FakeWorker.all.at(-1) };
}

test('host: Stop manda as figuras abertas no restore do Worker novo (e só quando há figuras)', () => {
  const { s } = newSession();
  const w1 = FakeWorker.all[0];
  s.run('plot(1)');
  w1.say({ type: 'fig', ops: [{ op: 'set', id: 1, spec: spec(1) }, { op: 'set', id: 2, spec: spec(2) }], current: 2 });
  w1.say({ type: 'fig', ops: [{ op: 'close', id: 1 }], current: 2 });
  assert.deepEqual(s.figureIds(), [2]);
  s.stop();
  const w2 = FakeWorker.all[1]; w2.say({ type: 'ready' });
  assert.equal(w2.sent[0].type, 'restore');
  assert.deepEqual(w2.sent[0].figures, { list: [spec(2)], current: 2 });
  // reset (novo Run) esvazia o espelho: o próximo restore não leva figuras
  s.run('x=1'); w2.say({ type: 'fig', ops: [{ op: 'reset' }], current: 0 }); w2.say({ type: 'done', stats: {} });
  s.stop();
  const w3 = FakeWorker.all[2]; w3.say({ type: 'ready' });
  assert.equal('figures' in w3.sent[0], false);
  s.dispose();
});

test('host: closeFigures/restoreFigure só com a sessão ociosa; atualizam o espelho e avisam o Worker', () => {
  const { s, w } = newSession();
  s.run('a');
  w().say({ type: 'fig', ops: [{ op: 'set', id: 1, spec: spec(1) }, { op: 'set', id: 2, spec: spec(2) }], current: 2 });
  assert.equal(s.closeFigures([1]), false, 'recusado durante a execução');
  assert.equal(s.restoreFigure(spec(5)), false);
  assert.deepEqual(s.figureIds(), [1, 2]);
  w().say({ type: 'done', stats: {} });
  w().sent.length = 0;
  assert.equal(s.closeFigures([2]), true);
  assert.deepEqual(w().sent.at(-1), { type: 'figures', action: 'close', ids: [2] });
  assert.deepEqual(s.figureIds(), [1]);
  assert.equal(s.restoreFigure(spec(1)), false, 'número ocupado');
  assert.equal(s.restoreFigure(spec(2)), true);
  assert.deepEqual(w().sent.at(-1), { type: 'figures', action: 'restore', spec: spec(2) });
  assert.equal(s.closeFigures('all'), true);
  assert.deepEqual(w().sent.at(-1), { type: 'figures', action: 'close', ids: [1, 2] });
  assert.deepEqual(s.figureIds(), []);
  s.dispose();
});

test('host: restoreWorkspace (depois de um Fast Run) também leva as figuras', () => {
  const { s, w } = newSession();
  s.restoreWorkspace();
  assert.equal('figures' in w().sent.at(-1), false);
  w().say({ type: 'fig', ops: [{ op: 'set', id: 3, spec: spec(3) }], current: 3 });
  s.restoreWorkspace();
  assert.deepEqual(w().sent.at(-1).figures, { list: [spec(3)], current: 3 });
  s.dispose();
});
