// Buffer circular (circbuf): entrada escalar, saída vetorial com as `size` últimas amostras, mais recente primeiro; período Ts; erros e descritor do editor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createRegistry } from '../assets/js/editor/document.js';
import { fastsimDomain, hasPeriod } from '../assets/js/editor/domains/fastsim.js';
import { valueText } from '../assets/js/editor/domains/fastsim-view.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fscb-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const P = (sig) => C(`P_${sig}`, 'probe', { u: sig }, { name: sig });
const model = (components, simulation) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-5, decimation: 1, ...simulation } });
const run = (m) => runModel(m, {}, { loader });
const dt = 1e-5;
const ramp = (params, extra = []) => run(model([C('R', 'ramp', { y: 'u' }, { slope: 1 / dt }), C('B', 'circbuf', { u: 'u', y: 'y' }, params), P('y'), ...extra], { tStop: 40 * dt, dt }));

test('saída vetorial de `size` elementos, mais recente primeiro; vazios valem x0', async () => {
  const Ts = 2 * dt, B = 4;
  const r = await ramp({ Ts, size: B, x0: -1 });
  assert.equal(r.signals.y.length, B);                       // um vetor de amostras por elemento
  const M = r.signals.y[0].length;
  assert.ok(M > B + 2);
  for (let n = 0; n < M; n++) for (let j = 0; j < B; j++) {
    const want = n - j >= 0 ? 2 * (n - j) : -1;              // u[n] = k = 2n (rampa em passos)
    assert.ok(Math.abs(r.signals.y[j][n] - want) < 1e-9, `n=${n} j=${j}: ${r.signals.y[j][n]} vs ${want}`);
  }
  assert.deepEqual(r.rates.y, { Ts, offset: 0 });
});

test('size = 1 devolve a própria amostra (passagem direta) e a saída é segurada entre amostras', async () => {
  const r = await ramp({ Ts: 3 * dt, size: 1 });
  const y = r.signals.y;
  const arr = Array.isArray(y) ? y[0] : y;
  arr.forEach((v, n) => assert.ok(Math.abs(v - 3 * n) < 1e-9));
});

test('size inválido (0, fracionário) dá erro; size aceita expressão', async () => {
  for (const size of [0, 2.5]) await assert.rejects(ramp({ Ts: dt, size }), /size/);
  const r = await ramp({ Ts: dt, size: '2*3' });
  assert.equal(r.signals.y.length, 6);
});

test('editor: descritor com Ts e size, período só no inspetor (sem Ts no desenho), etiqueta do tamanho', () => {
  const d = createRegistry([fastsimDomain]).getType('circbuf');
  assert.deepEqual(Object.keys(d.params).slice(0, 2), ['Ts', 'size']);
  assert.equal(typeof d.fieldHint, 'function');
  assert.match(d.fieldHint('Ts', '1e-4', {}), /10000 Hz/);
  assert.equal(hasPeriod({ type: 'circbuf', params: { Ts: '1e-4' } }), true);
  assert.equal(valueText({ type: 'circbuf', params: { Ts: '1e-4', size: '8' } }), '8');
});
