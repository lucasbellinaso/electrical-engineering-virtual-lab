// Quantizador do Fast Sim: bits <-> níveis (redundantes, bits fracionários), faixa de entrada e de saída, Ts (amostra e segura) e
// compatibilidade com modelos salvos com o passo `q` (docs/FAST-SIM.md, `quantizer`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runModel } from '../assets/js/fastsim/runner.js';
import { createRegistry, fromJSON } from '../assets/js/editor/document.js';
import { fastsimDomain, normalizeComponent } from '../assets/js/editor/domains/fastsim.js';
import { valueText, rateReadoutLines } from '../assets/js/editor/domains/fastsim-view.js';

const dir = mkdtempSync(join(tmpdir(), 'eevl-fsq-'));
let seq = 0;
const loader = (code) => { const f = join(dir, `m${seq++}.mjs`); writeFileSync(f, code); return import(pathToFileURL(f).href); };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const C = (id, type, ports, params = {}) => ({ id, type, ports, params });
const P = (sig) => C(`P_${sig}`, 'probe', { u: sig }, { name: sig });
const model = (components, simulation = {}) => ({ format: 'eevl-fastsim-model', version: 1, name: 't', netlist: { components }, simulation: { tStop: 1e-3, dt: 1e-4, decimation: 1, ...simulation } });
const run = (m) => runModel(m, {}, { loader });
const close = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

// u(t) = 1000 t: rampa de 0 a 3 em 30 passos de dt = 1e-4 (u[k] = 0.1 k)
const rampQ = (qParams, extra = {}) => run(model([C('R', 'ramp', { y: 'u' }, { slope: 1000 }), C('Q', 'quantizer', { u: 'u', y: 'y' }, qParams), P('y'), P('u')], { tStop: 3e-3, ...extra }));

test('faixa: 2 bits, entrada [0.5, 2.5], saída [-1, 1] dá os níveis -1, -1/3, 1/3, 1 e satura fora da faixa', async () => {
  const r = await rampQ({ bits: 2, levels: 4, inMin: 0.5, inMax: 2.5, outMin: -1, outMax: 1, q: 0 });
  const lv = [-1, -1 / 3, 1 / 3, 1];
  for (let i = 0; i < r.signals.y.length; i++) {
    const u = r.signals.u[i], idx = Math.min(3, Math.max(0, Math.round((u - 0.5) / 2 * 3)));
    assert.ok(close(r.signals.y[i], lv[idx]), `i=${i} u=${u} y=${r.signals.y[i]}`);
  }
  assert.equal(r.signals.y[0], -1);                                  // u = 0 < inMin satura no primeiro nível
  assert.ok(close(r.signals.y.at(-1), 1));                           // u = 3 > inMax satura no último
});

test('levels sozinho (sem bits) e bits sozinho (sem levels) são equivalentes; bits fracionário', async () => {
  const a = await rampQ({ levels: 8, inMin: 0, inMax: 3, outMin: 0, outMax: 7 });
  const b = await rampQ({ bits: 3, inMin: 0, inMax: 3, outMin: 0, outMax: 7 });
  assert.deepEqual(Array.from(a.signals.y), Array.from(b.signals.y));
  for (const v of a.signals.y) assert.ok(Number.isInteger(Math.round(v * 1e9) / 1e9)); // saída 0..7 = o índice
  const f = await rampQ({ bits: 1.5, inMin: 0, inMax: 3, outMin: -1, outMax: 1 });   // 2^1.5 = 2.83 níveis: M = 1.83, índices 0 e 1 (⌊M⌋)
  const set = new Set(Array.from(f.signals.y, (v) => Math.round(v * 1e9) / 1e9));
  assert.ok(set.size >= 2 && set.size <= 3, [...set].join());
});

test('dtype int emite o índice; níveis e faixa inválidos dão erro', async () => {
  const r = await rampQ({ bits: 3, inMin: 0, inMax: 3, dtype: 'int' });
  assert.deepEqual([...new Set(Array.from(r.signals.y))].sort((x, y) => x - y), [0, 1, 2, 3, 4, 5, 6, 7]);
  await assert.rejects(rampQ({ levels: 1 }), /níveis/);
  await assert.rejects(rampQ({ inMin: 1, inMax: 1 }), /inMax deve ser maior/);
});

test('modelo antigo (só q) segue o passo fixo; q = 0 e sem campos novos usa a faixa padrão', async () => {
  const r = await rampQ({ q: 0.25 });
  for (let i = 0; i < r.signals.y.length; i++) assert.ok(close(r.signals.y[i], 0.25 * Math.round(r.signals.u[i] / 0.25)));
  const d = await rampQ({});
  assert.ok(new Set(Array.from(d.signals.y, (v) => v.toFixed(9))).size > 10);   // 8 bits em [-1, 1]: u = 0.1 k, saturando em 1
});

test('Ts > 0: amostra, quantiza e segura; a saída tem a taxa Ts', async () => {
  const dt = 1e-4, Ts = 5 * dt;
  const r = await rampQ({ Ts, bits: 3, inMin: 0, inMax: 3, outMin: 0, outMax: 7 }, { dt });
  assert.deepEqual(r.rates.y, { Ts, offset: 0 });
  const u = r.signals.u;
  r.signals.y.forEach((v, n) => { const uk = 0.5 * n; assert.ok(close(v, Math.min(7, Math.max(0, Math.round(uk / 3 * 7)))), `n=${n} v=${v}`); });
  assert.ok(u.length > 0);
});

test('editor: quantizer com Ts vira quantizer_s no motor; sem Ts continua quantizer', () => {
  assert.equal(normalizeComponent({ id: 'Q', type: 'quantizer', params: { Ts: '0', bits: '8' } }).type, 'quantizer');
  assert.equal(normalizeComponent({ id: 'Q', type: 'quantizer', params: { bits: '8' } }).type, 'quantizer');
  assert.equal(normalizeComponent({ id: 'Q', type: 'quantizer', params: { Ts: '1e-4' } }).type, 'quantizer_s');
  assert.equal(normalizeComponent({ id: 'Q', type: 'quantizer', params: { Ts: 'Tq' } }).type, 'quantizer_s');
});

test('editor: bits e níveis se preenchem mutuamente (10 bits = 1024; bits fracionário); arquivo antigo abre com q', () => {
  const registry = createRegistry([fastsimDomain]);
  const d = registry.getType('quantizer');
  const base = Object.fromEntries(Object.entries(d.params).map(([k, s]) => [k, s.default]));
  assert.deepEqual(d.derive({ ...base, bits: '10' }, 'bits'), { set: { levels: '1024' } });
  assert.deepEqual(d.derive({ ...base, levels: '1024' }, 'levels'), { set: { bits: '10' } });
  assert.deepEqual(d.derive({ ...base, bits: '1.5' }, 'bits'), { set: { levels: '2.82842712475' } });
  assert.deepEqual(d.derive({ ...base, bits: 'nb' }, 'bits'), {});          // variável: o outro campo não muda
  assert.deepEqual(d.derive({ ...base, levels: '1' }, 'levels'), {});
  // arquivo salvo antes: só q; os campos novos recebem o padrão, q continua valendo
  const comp = { id: 'QZ1', type: 'quantizer', domainId: 'fastsim', position: { x: 0, y: 0 }, rotation: 0, mirror: false, params: { q: '0.1' } };
  const old = { format: 'eevl-editor-document', version: 4, domain: 'fastsim', meta: {}, counters: { component: {}, wire: 1, junction: 0 }, junctions: [], components: [comp], wires: [] };
  const c = fromJSON(old, registry).state.components[0];
  assert.equal(c.params.q, '0.1'); assert.equal(c.params.bits, '8'); assert.equal(c.params.Ts, '0'); assert.equal(c.params.inMax, '1');
});

test('desenho: valor mostra os bits (ou q legado) e fs/ωs só com Ts > 0', () => {
  assert.equal(valueText({ type: 'quantizer', params: { bits: '10', q: '0' } }), '10 bits');
  assert.equal(valueText({ type: 'quantizer', params: { bits: '10', q: '0.1' } }), 'q = 0.1');
  assert.deepEqual(rateReadoutLines({ type: 'quantizer', params: { Ts: '0' } }), []);
  assert.deepEqual(rateReadoutLines({ type: 'quantizer', params: { Ts: '1e-4' } }), ['fₛ = 10000 Hz', 'ωₛ = 62832 rad/s']);
});
