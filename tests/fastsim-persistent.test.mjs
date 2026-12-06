// Blocos script do fast-sim: `persistent` por bloco, chamada sem S, `args` e compatibilidade com S (docs/FAST-SIM.md seção 4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsp-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const last = (a) => a[a.length - 1];

/** Modelo netlist: constantes -> script blocks -> probes. `blocks`: [{id, params, in:[sig], out:[sig]}] */
const model = (functions, blocks, extra = {}) => ({
  format: 'eevl-fastsim-model', version: 1, name: 'm', constants: {}, parameters: {}, states: extra.states ?? {},
  scripts: { init: extra.init ?? '', functions, post: '' },
  simulation: { tStop: 0.0009, dt: 1e-4, decimation: 1 },
  netlist: { components: [
    { id: 'C1', type: 'constant', params: { value: '2' }, ports: { y: 'u' } },
    ...blocks.map((b) => ({ id: b.id, type: 'script', params: { nin: 1, nout: 1, ...b.params }, ports: { u1: 'u', y1: b.out } })),
    ...blocks.map((b) => ({ id: `P_${b.id}`, type: 'probe', params: { name: b.out }, ports: { u: b.out } })),
  ] },
});

test('dois blocos com a mesma função têm contadores persistent independentes', async () => {
  const f = 'function y = cnt(u, t)\n  persistent n = 0\n  n = n + u;\n  y = n;\nend\n';
  const m = model(f, [{ id: 'A', params: { fn: 'cnt' }, out: 'ya' }, { id: 'B', params: { fn: 'cnt' }, out: 'yb' }]);
  const r = await runModel(m, {}, { loader });
  const n = r.t.length; assert.ok(n > 5);
  assert.deepEqual(Array.from(r.signals.ya), Array.from({ length: n }, (_, k) => 2 * (k + 1)));
  assert.deepEqual(Array.from(r.signals.yb), Array.from(r.signals.ya));   // se compartilhassem estado, um deles andaria 2x
});

test('cada simulação começa com estado novo', async () => {
  const f = 'function y = cnt(u)\n  persistent n = 0\n  n = n + u;\n  y = n;\nend\n';
  const m = model(f, [{ id: 'A', params: { fn: 'cnt' }, out: 'ya' }]);
  const r1 = await runModel(m, {}, { loader }), r2 = await runModel(m, {}, { loader });
  assert.equal(r1.signals.ya[0], 2);
  assert.equal(last(r1.signals.ya), last(r2.signals.ya));
  assert.equal(r2.signals.ya[0], 2);
});

test('chamada sem S: t entra só se a função o declara', async () => {
  const withT = model('function y = f(u, t)\n  y = t;\nend\n', [{ id: 'A', params: { fn: 'f' }, out: 'ya' }]);
  const noT = model('function y = g(u)\n  y = u + 1;\nend\n', [{ id: 'A', params: { fn: 'g' }, out: 'ya' }]);
  const a = await runModel(withT, {}, { loader }), b = await runModel(noT, {}, { loader });
  assert.ok(last(a.signals.ya) > 0 && Math.abs(a.signals.ya[3] - a.signals.ya[2] - 1e-4) < 1e-12, 'y = t (cresce dt por passo)');
  assert.equal(last(b.signals.ya), 3);
  const bad = model('function y = h()\n  y = 1;\nend\n', [{ id: 'A', params: { fn: 'h' }, out: 'ya' }]);
  await assert.rejects(runModel(bad, {}, { loader }), /declara 0 entrada/);
});

test('args: expressões do init (vetor, escalar, vírgulas aninhadas) vão depois de u e t', async () => {
  const f = 'function y = ga(u, t, K, g)\n  y = u*K(2) + g + numel(K);\nend\n';
  const m = model(f, [{ id: 'A', params: { fn: 'ga', args: 'K, max(1, 3)' }, out: 'ya' }], { init: 'K = [10 20 30];' });
  const r = await runModel(m, {}, { loader });
  assert.equal(last(r.signals.ya), 2 * 20 + 3 + 3);
  // sem t declarado: u, K
  const m2 = model('function y = ga(u, K)\n  y = u + K;\nend\n', [{ id: 'A', params: { fn: 'ga', args: 'Kc' }, out: 'ya' }], { init: 'Kc = 5;' });
  assert.equal(last((await runModel(m2, {}, { loader })).signals.ya), 7);
});

test('compatibilidade: state (vetor S) continua valendo, inclusive com args', async () => {
  const f = 'function [y, S] = acc(u, t, S)\n  S(1) = S(1) + u;\n  y = S(1);\nend\n';
  const m = model(f, [{ id: 'A', params: { fn: 'acc', state: 'S0' }, out: 'ya' }, { id: 'B', params: { fn: 'acc', state: 'S0' }, out: 'yb' }], { states: { S0: '[100]' } });
  const r = await runModel(m, {}, { loader });
  assert.equal(r.signals.ya[0], 102); assert.equal(last(r.signals.ya), 100 + 2 * r.t.length);
  assert.deepEqual(Array.from(r.signals.yb), Array.from(r.signals.ya));
  const f2 = 'function [y, S] = acc2(u, t, S, g)\n  S(1) = S(1) + g*u;\n  y = S(1);\nend\n';
  const m2 = model(f2, [{ id: 'A', params: { fn: 'acc2', state: 'S0', args: '3' }, out: 'ya' }], { states: { S0: '[0]' } });
  assert.equal((await runModel(m2, {}, { loader })).signals.ya[0], 6);
});
